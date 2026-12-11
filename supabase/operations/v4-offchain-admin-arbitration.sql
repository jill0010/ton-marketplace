begin;
-- An administrator may constrain the existing approved executor, never create
-- a signer authorization or override the on-chain/ownership safety conditions.
create table if not exists v4_channel_admin_private.arbitration(
 order_id uuid primary key references public.v4_offchain_delivery(order_id),
 outcome text not null check(outcome in ('refund','settlement','pending')),
 actor uuid not null, reason text not null, expires_at timestamptz,
 request_id uuid not null unique, created_at timestamptz not null default clock_timestamp(),
 check((outcome='pending')=(expires_at is null))
);
create table if not exists v4_channel_admin_private.arbitration_audit(
 request_id uuid primary key, order_id uuid not null references public.v4_offchain_delivery(order_id),
 outcome text not null, actor uuid not null, reason text not null, created_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.arbitration enable row level security;
alter table v4_channel_admin_private.arbitration_audit enable row level security;
revoke all on v4_channel_admin_private.arbitration,v4_channel_admin_private.arbitration_audit from public,anon,authenticated,service_role;
create or replace function v4_channel_admin_private.set_arbitration(p_order uuid,p_outcome text,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); prior v4_channel_admin_private.arbitration_audit%rowtype; d public.v4_offchain_delivery%rowtype; o public.v4_offchain_orders%rowtype;
begin
 if p_order is null or p_outcome is null or p_outcome not in ('refund','settlement','pending') or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid arbitration';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into prior from v4_channel_admin_private.arbitration_audit where request_id=p_request;
 if found then
  if row(prior.order_id,prior.outcome,prior.actor,prior.reason) is distinct from row(p_order,p_outcome,a,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 select * into d from public.v4_offchain_delivery where order_id=p_order;
 select * into o from public.v4_offchain_orders where id=p_order;
 if d.order_id is null or o.id is null or d.network_global_id<>-3 or o.state<>'pilot_locked' or d.state in ('settled','refunded') or exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=p_order) then raise exception 'Open undisbursed pilot order required';end if;
 if p_outcome<>'pending' then
  if exists(select 1 from v4_channel_admin_private.execution_holds where scope in ('admin_money',p_outcome,'order:'||p_order::text)) then raise exception 'Execution held';end if;
  if p_outcome='settlement' and (d.state<>'delivery_review' or d.observation is distinct from 'recipient_owner') then raise exception 'Recipient ownership required';end if;
  if p_outcome='refund' and (d.state<>'refund_review' or d.observation is distinct from 'seller_owner' or d.recipient_seen_at is not null or d.cancellation_requested_at is null or d.cancellation_requested_at<d.funded_at+interval '24 hours' or d.cancellation_notice_at is null or d.cancellation_notice_at>clock_timestamp()-interval '1 hour' or not exists(select 1 from public.v4_offchain_delivery_notices n where n.order_id=p_order and n.kind='cancel' and n.sent_at is not null and n.sent_at<=d.cancellation_notice_at)) then raise exception 'Refund protection required';end if;
  if d.observed_at is null or d.observed_at<clock_timestamp()-interval '2 minutes' then raise exception 'Fresh ownership observation required';end if;
 end if;
 insert into v4_channel_admin_private.arbitration(order_id,outcome,actor,reason,expires_at,request_id) values(p_order,p_outcome,a,btrim(p_reason),case when p_outcome='pending' then null else clock_timestamp()+interval '24 hours' end,p_request)
 on conflict(order_id) do update set outcome=excluded.outcome,actor=excluded.actor,reason=excluded.reason,expires_at=excluded.expires_at,request_id=excluded.request_id,created_at=clock_timestamp();
 insert into v4_channel_admin_private.arbitration_audit(request_id,order_id,outcome,actor,reason) values(p_request,p_order,p_outcome,a,btrim(p_reason));
 return true;
end $fn$;
-- Pending/expired arbitration remains fail-closed. No change for orders not
-- explicitly enrolled in arbitration, including the existing refund pilot.
create or replace function v4_channel_admin_private.execution_clear(p_order uuid,p_outcome text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce(p_outcome in ('refund','settlement'),false)
 and exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 where d.order_id=p_order and d.network_global_id=-3 and o.state='pilot_locked'
 and ((p_outcome='refund' and d.state='refund_review' and d.observation='seller_owner' and d.recipient_seen_at is null)
 or (p_outcome='settlement' and d.state='delivery_review' and d.observation='recipient_owner')))
 and not exists(select 1 from v4_channel_admin_private.execution_holds h where h.scope in (p_outcome,'order:'||p_order::text))
 and not exists(select 1 from v4_channel_admin_private.dispatch_admissions a where a.order_id=p_order)
 and (not exists(select 1 from v4_channel_admin_private.arbitration a where a.order_id=p_order)
 or (exists(select 1 from v4_channel_admin_private.arbitration a where a.order_id=p_order and a.outcome=p_outcome and a.expires_at>now())
 and not exists(select 1 from v4_channel_admin_private.execution_holds where scope='admin_money')))
$fn$;
-- Budget is a managerial cap, NOT a blockchain balance or spendable funds.
create table if not exists v4_channel_admin_private.ops_budget(
 singleton boolean primary key default true check(singleton),
 cap_nano bigint not null default 0 check(cap_nano between 0 and 999999999999999999)
);
insert into v4_channel_admin_private.ops_budget(singleton) values(true) on conflict do nothing;
create table if not exists v4_channel_admin_private.ops_requests(
 id uuid primary key, order_id uuid not null references public.v4_offchain_delivery(order_id),
 kind text not null check(kind in ('gas_shortfall','compensation')), recipient_wallet text not null check(recipient_wallet ~ '^0:[a-f0-9]{64}$'),
 amount_nano bigint not null check(amount_nano between 1 and 999999999999999999),
 actor uuid not null, reason text not null, created_at timestamptz not null default clock_timestamp()
);
create unique index if not exists v4_channel_ops_order_kind on v4_channel_admin_private.ops_requests(order_id,kind);
create table if not exists v4_channel_admin_private.ops_cancellations(
 id uuid primary key references v4_channel_admin_private.ops_requests(id), request_id uuid not null unique, actor uuid not null, reason text not null, created_at timestamptz not null default clock_timestamp()
);
create table if not exists v4_channel_admin_private.ops_budget_audit(
 request_id uuid primary key, actor uuid not null, old_cap bigint not null, new_cap bigint not null, reason text not null, created_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.ops_budget enable row level security;
alter table v4_channel_admin_private.ops_requests enable row level security;
alter table v4_channel_admin_private.ops_cancellations enable row level security;
alter table v4_channel_admin_private.ops_budget_audit enable row level security;
revoke all on v4_channel_admin_private.ops_budget,v4_channel_admin_private.ops_requests,v4_channel_admin_private.ops_cancellations,v4_channel_admin_private.ops_budget_audit from public,anon,authenticated,service_role;
create or replace function v4_channel_admin_private.ops_reserved()
returns numeric language sql stable security invoker set search_path='' as $fn$
 select coalesce(sum(r.amount_nano),0) from v4_channel_admin_private.ops_requests r where not exists(select 1 from v4_channel_admin_private.ops_cancellations c where c.id=r.id)
$fn$;
create or replace function v4_channel_admin_private.set_ops_budget(p_cap text,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); old v4_channel_admin_private.ops_budget_audit%rowtype; cap bigint;
begin
 if p_cap is null or p_cap !~ '^(0|[1-9][0-9]{0,17})$' or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid budget';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into old from v4_channel_admin_private.ops_budget_audit where request_id=p_request;
 if found then
  if row(old.actor,old.new_cap,old.reason) is distinct from row(a,p_cap::bigint,btrim(p_reason)) then raise exception 'Request conflict';end if;return true;
 end if;
 select cap_nano into strict cap from v4_channel_admin_private.ops_budget where singleton;
 if p_cap::bigint<v4_channel_admin_private.ops_reserved() then raise exception 'Budget below reserved amount';end if;
 update v4_channel_admin_private.ops_budget set cap_nano=p_cap::bigint where singleton;
 insert into v4_channel_admin_private.ops_budget_audit(request_id,actor,old_cap,new_cap,reason) values(p_request,a,cap,p_cap::bigint,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.request_ops(p_order uuid,p_kind text,p_amount text,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); wallet text; old v4_channel_admin_private.ops_requests%rowtype; cap bigint;
begin
 if p_order is null or p_kind is null or p_kind not in ('gas_shortfall','compensation') or p_amount is null or p_amount !~ '^[1-9][0-9]{0,17}$' or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid operating request';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into old from v4_channel_admin_private.ops_requests where id=p_request;
 if found then
  if row(old.order_id,old.kind,old.amount_nano,old.actor,old.reason) is distinct from row(p_order,p_kind,p_amount::bigint,a,btrim(p_reason)) then raise exception 'Request conflict';end if;return true;
 end if;
 if exists(select 1 from v4_channel_admin_private.execution_holds where scope='admin_money') then raise exception 'Admin money held';end if;
 -- A request is linked only to an original funded buyer. Gas shortfall is
 -- recorded as a claim for review, not an authorization to send to a vault.
 select o.buyer_wallet into wallet from public.v4_offchain_orders o join public.v4_offchain_delivery d on d.order_id=o.id where o.id=p_order and d.network_global_id=-3;
 if not found then raise exception 'Funded order required';end if;
 select cap_nano into strict cap from v4_channel_admin_private.ops_budget where singleton;
 if v4_channel_admin_private.ops_reserved()+p_amount::bigint>cap then raise exception 'Operating budget exceeded';end if;
 insert into v4_channel_admin_private.ops_requests(id,order_id,kind,recipient_wallet,amount_nano,actor,reason) values(p_request,p_order,p_kind,wallet,p_amount::bigint,a,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.cancel_ops(p_id uuid,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); old v4_channel_admin_private.ops_cancellations%rowtype;
begin
 if p_id is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid cancellation';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into old from v4_channel_admin_private.ops_cancellations where id=p_id;
 if found then
  if row(old.request_id,old.actor,old.reason) is distinct from row(p_request,a,btrim(p_reason)) then raise exception 'Already cancelled';end if;return true;
 end if;
 insert into v4_channel_admin_private.ops_cancellations(id,request_id,actor,reason) values(p_id,p_request,a,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.arbitration_snapshot(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.require_admin();
 return jsonb_build_object('arbitration',(select to_jsonb(a) from v4_channel_admin_private.arbitration a where order_id=p_order),
 'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.arbitration_audit where order_id=p_order order by created_at desc limit 50)a),
 'cap_nano',(select cap_nano::text from v4_channel_admin_private.ops_budget where singleton),
 'reserved_nano',v4_channel_admin_private.ops_reserved()::text,
 'requests',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc),'[]'::jsonb) from (select r.id,r.order_id,r.kind,r.recipient_wallet,r.amount_nano::text,r.reason,r.created_at,c.created_at as cancelled_at from v4_channel_admin_private.ops_requests r left join v4_channel_admin_private.ops_cancellations c on c.id=r.id where p_order is null or r.order_id=p_order order by r.created_at desc limit 100)r));
end $fn$;
create or replace function public.v4_channel_admin_arbitration_snapshot(p_order uuid) returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.arbitration_snapshot(p_order) $fn$;
create or replace function public.v4_channel_admin_set_arbitration(p_order uuid,p_outcome text,p_reason text,p_request uuid) returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.set_arbitration(p_order,p_outcome,p_reason,p_request) $fn$;
create or replace function public.v4_channel_admin_set_ops_budget(p_cap text,p_reason text,p_request uuid) returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.set_ops_budget(p_cap,p_reason,p_request) $fn$;
create or replace function public.v4_channel_admin_request_ops(p_order uuid,p_kind text,p_amount text,p_reason text,p_request uuid) returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.request_ops(p_order,p_kind,p_amount,p_reason,p_request) $fn$;
create or replace function public.v4_channel_admin_cancel_ops(p_id uuid,p_reason text,p_request uuid) returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.cancel_ops(p_id,p_reason,p_request) $fn$;
revoke all on function v4_channel_admin_private.ops_reserved(),v4_channel_admin_private.set_arbitration(uuid,text,text,uuid),v4_channel_admin_private.set_ops_budget(text,text,uuid),v4_channel_admin_private.request_ops(uuid,text,text,text,uuid),v4_channel_admin_private.cancel_ops(uuid,text,uuid),v4_channel_admin_private.arbitration_snapshot(uuid),public.v4_channel_admin_arbitration_snapshot(uuid),public.v4_channel_admin_set_arbitration(uuid,text,text,uuid),public.v4_channel_admin_set_ops_budget(text,text,uuid),public.v4_channel_admin_request_ops(uuid,text,text,text,uuid),public.v4_channel_admin_cancel_ops(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.set_arbitration(uuid,text,text,uuid),v4_channel_admin_private.set_ops_budget(text,text,uuid),v4_channel_admin_private.request_ops(uuid,text,text,text,uuid),v4_channel_admin_private.cancel_ops(uuid,text,uuid),v4_channel_admin_private.arbitration_snapshot(uuid),public.v4_channel_admin_arbitration_snapshot(uuid),public.v4_channel_admin_set_arbitration(uuid,text,text,uuid),public.v4_channel_admin_set_ops_budget(text,text,uuid),public.v4_channel_admin_request_ops(uuid,text,text,text,uuid),public.v4_channel_admin_cancel_ops(uuid,text,uuid) to authenticated;
commit;
