begin;
-- These gates restrict the updated automatic Testnet executor; never authorize
-- a payout, change custody, or prevent receipt reconciliation.
create table if not exists v4_channel_admin_private.execution_holds(
 scope text primary key check(scope in ('settlement','refund','admin_money') or scope ~ '^order:[0-9a-f-]{36}$'),
 actor uuid not null, reason text not null, created_at timestamptz not null default clock_timestamp()
);
create table if not exists v4_channel_admin_private.execution_audit(
 request_id uuid primary key, scope text not null, held boolean not null, actor uuid not null,
 reason text not null, created_at timestamptz not null default clock_timestamp()
);
create table if not exists v4_channel_admin_private.dispatch_admissions(
 order_id uuid primary key references public.v4_offchain_delivery(order_id),
 outcome text not null check(outcome in ('settlement','refund')),
 statement_hash text not null unique check(statement_hash ~ '^[a-f0-9]{64}$'),
 admitted_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.execution_holds enable row level security;
alter table v4_channel_admin_private.execution_audit enable row level security;
alter table v4_channel_admin_private.dispatch_admissions enable row level security;
revoke all on v4_channel_admin_private.execution_holds,v4_channel_admin_private.execution_audit,v4_channel_admin_private.dispatch_admissions from public,anon,authenticated,service_role;
create or replace function v4_channel_admin_private.execution_clear(p_order uuid,p_outcome text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce(p_outcome in ('refund','settlement'),false)
 and exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 where d.order_id=p_order and d.network_global_id=-3 and o.state='pilot_locked'
 and ((p_outcome='refund' and d.state='refund_review' and d.observation='seller_owner' and d.recipient_seen_at is null)
 or (p_outcome='settlement' and d.state='delivery_review' and d.observation='recipient_owner')))
 and not exists(select 1 from v4_channel_admin_private.execution_holds h where h.scope in (p_outcome,'order:'||p_order::text))
 and not exists(select 1 from v4_channel_admin_private.dispatch_admissions a where a.order_id=p_order)
$fn$;
-- Owner-only interfaces, called via the existing pinned CLI from the executor.
create or replace function public.v4_channel_execution_clear(p_order uuid,p_outcome text)
returns boolean language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.execution_clear(p_order,p_outcome) $fn$;
create or replace function public.v4_channel_admit_dispatch(p_order uuid,p_outcome text,p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
begin
 if p_order is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then return false;end if;
 -- Admission and holds are serialized. Never grant a second admission even
 -- for an identical hash: a lost response is an uncertain submission.
 perform pg_catalog.pg_advisory_xact_lock(41968);
 if not v4_channel_admin_private.execution_clear(p_order,p_outcome) then return false;end if;
 insert into v4_channel_admin_private.dispatch_admissions(order_id,outcome,statement_hash) values(p_order,p_outcome,p_hash);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.set_execution_hold(p_scope text,p_held boolean,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); old v4_channel_admin_private.execution_audit%rowtype; oid uuid;
begin
 if p_scope is null or not(p_scope in ('settlement','refund','admin_money') or p_scope ~ '^order:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$') or p_held is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid execution hold';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into old from v4_channel_admin_private.execution_audit where request_id=p_request;
 if found then
  if row(old.scope,old.held,old.actor,old.reason) is distinct from row(p_scope,p_held,a,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 if p_scope like 'order:%' then
  oid:=substring(p_scope from 7)::uuid;
  if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state not in ('settled','refunded')) then raise exception 'Open funded order required';end if;
  if exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=oid) then raise exception 'Dispatch already admitted; reconcile only';end if;
 end if;
 if p_held then
  insert into v4_channel_admin_private.execution_holds(scope,actor,reason) values(p_scope,a,btrim(p_reason))
  on conflict(scope) do update set actor=excluded.actor,reason=excluded.reason,created_at=excluded.created_at;
 else delete from v4_channel_admin_private.execution_holds where scope=p_scope;end if;
 insert into v4_channel_admin_private.execution_audit(request_id,scope,held,actor,reason) values(p_request,p_scope,p_held,a,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.execution_snapshot(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.require_admin();
 return jsonb_build_object('holds',(select coalesce(jsonb_agg(to_jsonb(h) order by h.created_at desc),'[]'::jsonb) from v4_channel_admin_private.execution_holds h where h.scope in ('settlement','refund','admin_money','order:'||p_order::text)),
 'admission',(select to_jsonb(a) from v4_channel_admin_private.dispatch_admissions a where a.order_id=p_order),
 'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.execution_audit where scope in ('settlement','refund','admin_money','order:'||p_order::text) order by created_at desc limit 100)a));
end $fn$;
create or replace function public.v4_channel_admin_execution_snapshot(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.execution_snapshot(p_order) $fn$;
create or replace function public.v4_channel_admin_set_execution_hold(p_scope text,p_held boolean,p_reason text,p_request uuid)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.set_execution_hold(p_scope,p_held,p_reason,p_request) $fn$;
revoke all on function v4_channel_admin_private.execution_clear(uuid,text),public.v4_channel_execution_clear(uuid,text),public.v4_channel_admit_dispatch(uuid,text,text),v4_channel_admin_private.set_execution_hold(text,boolean,text,uuid),v4_channel_admin_private.execution_snapshot(uuid),public.v4_channel_admin_execution_snapshot(uuid),public.v4_channel_admin_set_execution_hold(text,boolean,text,uuid) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.set_execution_hold(text,boolean,text,uuid),v4_channel_admin_private.execution_snapshot(uuid),public.v4_channel_admin_execution_snapshot(uuid),public.v4_channel_admin_set_execution_hold(text,boolean,text,uuid) to authenticated;
commit;
