begin;
-- Pilot reputation is isolated from future mainnet reputation. Default: no enforcement.
create table if not exists v4_channel_admin_private.reputation_policy(
 singleton boolean primary key default true check(singleton),
 pilot_enforce boolean not null default false,
 public_display boolean not null default false,
 window_days integer not null default 30 check(window_days between 7 and 90),
 threshold_24 integer not null default 3 check(threshold_24 between 1 and 50),
 threshold_72 integer not null default 4,
 threshold_168 integer not null default 5,
 threshold_indef integer not null default 6,
 check(threshold_24<threshold_72 and threshold_72<threshold_168 and threshold_168<threshold_indef and threshold_indef<=100)
);
insert into v4_channel_admin_private.reputation_policy(singleton) values(true) on conflict do nothing;
create table if not exists v4_channel_admin_private.fault_events(
 request_id uuid primary key, order_id uuid not null references public.v4_offchain_testnet_refunds(order_id),
 seller_id text not null, actor uuid not null, verdict text not null check(verdict in ('seller_fault','no_seller_fault')),
 reason text not null check(length(btrim(reason)) between 5 and 1000),
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists v4_channel_fault_order_idx on v4_channel_admin_private.fault_events(order_id,created_at desc,request_id);
create index if not exists v4_channel_fault_seller_idx on v4_channel_admin_private.fault_events(seller_id,created_at desc);
create table if not exists v4_channel_admin_private.reputation_audit(
 request_id uuid primary key, actor uuid not null, settings jsonb not null, reason text not null,
 created_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.reputation_policy enable row level security;
alter table v4_channel_admin_private.fault_events enable row level security;
alter table v4_channel_admin_private.reputation_audit enable row level security;
revoke all on v4_channel_admin_private.reputation_policy,v4_channel_admin_private.fault_events,v4_channel_admin_private.reputation_audit from public,anon,authenticated,service_role;
-- A new verdict is appended, never overwrites the original. Reversals remove the
-- order from current counts. First fault timestamp is immutable for the window.
create or replace function v4_channel_admin_private.active_faults(p_seller text)
returns table(order_id uuid,first_fault_at timestamptz)
language sql stable security invoker set search_path='' as $fn$
 select latest.order_id,firsts.first_fault_at
 from (select distinct on (f.order_id) f.order_id,f.verdict from v4_channel_admin_private.fault_events f
 where f.seller_id=p_seller order by f.order_id,f.created_at desc,f.request_id desc)latest
 join (select f.order_id,min(f.created_at) as first_fault_at from v4_channel_admin_private.fault_events f
 where f.seller_id=p_seller and f.verdict='seller_fault' group by f.order_id)firsts using(order_id)
 where latest.verdict='seller_fault'
$fn$;
-- Calculate the penalty at the latest confirmed fault, not on each read.
-- Indefinite restrictions persist until a verdict correction or policy disable.
create or replace function v4_channel_admin_private.pilot_reputation(p_seller text)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare p v4_channel_admin_private.reputation_policy%rowtype; successes bigint; faults bigint; recent bigint; last_fault timestamptz; peak bigint; deadline timestamptz; level text:='none';
begin
 select * into strict p from v4_channel_admin_private.reputation_policy where singleton;
 select count(*) into successes from public.v4_offchain_testnet_settlements s join public.v4_offchain_orders o on o.id=s.order_id
 join public.v4_offchain_delivery d on d.order_id=o.id and d.vault=s.vault
 where o.seller_telegram_id=p_seller and o.state='settled' and d.state='settled';
 select count(*),count(*) filter(where first_fault_at>now()-make_interval(days=>p.window_days)),max(first_fault_at)
 into faults,recent,last_fault from v4_channel_admin_private.active_faults(p_seller);
 select coalesce(max(n),0) into peak from (
 select (select count(*) from v4_channel_admin_private.active_faults(p_seller) b where b.first_fault_at between a.first_fault_at-make_interval(days=>p.window_days) and a.first_fault_at) as n
 from v4_channel_admin_private.active_faults(p_seller) a)x;
 if peak>=p.threshold_indef then level:='indefinite';
 elsif last_fault is not null then
  select count(*) into peak from v4_channel_admin_private.active_faults(p_seller) a where a.first_fault_at between last_fault-make_interval(days=>p.window_days) and last_fault;
  if peak>=p.threshold_168 then deadline:=last_fault+interval '7 days';
  elsif peak>=p.threshold_72 then deadline:=last_fault+interval '72 hours';
  elsif peak>=p.threshold_24 then deadline:=last_fault+interval '24 hours';end if;
  if deadline>now() then level:='temporary';elsif recent>0 then level:='warning';else deadline:=null;end if;
 end if;
 return jsonb_build_object('network','testnet','successes',successes,'seller_faults',faults,'recent_faults',recent,
 'fulfillment_pct',case when successes+faults>0 then round(100.0*successes/(successes+faults),2) else null end,
 'level',level,'expires_at',case when level='temporary' then deadline else null end,
 'enforced',p.pilot_enforce and level in ('temporary','indefinite'));
end $fn$;
-- Preserve manual restrictions; pilot sanctions never replace or delete them.
create or replace function v4_channel_admin_private.blocked(p_operation text,p_chat text,p_seller text)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists(select 1 from v4_channel_admin_private.restrictions r
 where r.scope in (p_operation,'channel:'||p_chat,'seller:'||p_seller)
 and (r.expires_at is null or r.expires_at>now()))
 or case when (select pilot_enforce from v4_channel_admin_private.reputation_policy where singleton)
 then coalesce((v4_channel_admin_private.pilot_reputation(p_seller)->>'enforced')::boolean,false) else false end
$fn$;
create or replace function v4_channel_admin_private.record_fault(p_order uuid,p_verdict text,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); seller text; old v4_channel_admin_private.fault_events%rowtype;
begin
 if p_order is null or p_request is null or p_verdict is null or p_verdict not in ('seller_fault','no_seller_fault') or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid verdict';end if;
 perform pg_catalog.pg_advisory_xact_lock(41967);
 select o.seller_telegram_id into seller from public.v4_offchain_orders o
 join public.v4_offchain_delivery d on d.order_id=o.id
 join public.v4_offchain_testnet_refunds r on r.order_id=o.id and r.vault=d.vault
 where o.id=p_order and o.state='refunded' and d.state='refunded' and r.network_global_id=-3;
 if not found then raise exception 'Verified terminal refund required';end if;
 select * into old from v4_channel_admin_private.fault_events where request_id=p_request;
 if found then
  if row(old.order_id,old.actor,old.verdict,old.reason) is distinct from row(p_order,a,p_verdict,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 insert into v4_channel_admin_private.fault_events(request_id,order_id,seller_id,actor,verdict,reason) values(p_request,p_order,seller,a,p_verdict,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.set_reputation_policy(p_enforce boolean,p_display boolean,p_days integer,p_24 integer,p_72 integer,p_168 integer,p_indef integer,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); j jsonb; old v4_channel_admin_private.reputation_audit%rowtype;
begin
 if p_enforce is null or p_display is null or p_days is null or p_24 is null or p_72 is null or p_168 is null or p_indef is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid policy';end if;
 j:=jsonb_build_object('pilot_enforce',p_enforce,'public_display',p_display,'window_days',p_days,'threshold_24',p_24,'threshold_72',p_72,'threshold_168',p_168,'threshold_indef',p_indef);
 perform pg_catalog.pg_advisory_xact_lock(41967);
 select * into old from v4_channel_admin_private.reputation_audit where request_id=p_request;
 if found then
  if row(old.actor,old.settings,old.reason) is distinct from row(a,j,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 update v4_channel_admin_private.reputation_policy set pilot_enforce=p_enforce,public_display=p_display,window_days=p_days,threshold_24=p_24,threshold_72=p_72,threshold_168=p_168,threshold_indef=p_indef where singleton;
 insert into v4_channel_admin_private.reputation_audit(request_id,actor,settings,reason) values(p_request,a,j,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.reputation_snapshot(p_seller text,p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.require_admin();
 return jsonb_build_object('policy',(select to_jsonb(p)-'singleton' from v4_channel_admin_private.reputation_policy p where singleton),
 'stats',case when p_seller is not null then v4_channel_admin_private.pilot_reputation(p_seller) else null end,
 'faults',(select coalesce(jsonb_agg(to_jsonb(f) order by f.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.fault_events where order_id=p_order order by created_at desc limit 100)f),
 'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.reputation_audit order by created_at desc limit 30)a));
end $fn$;
create or replace function public.v4_channel_admin_record_fault(p_order uuid,p_verdict text,p_reason text,p_request uuid)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.record_fault(p_order,p_verdict,p_reason,p_request) $fn$;
create or replace function public.v4_channel_admin_set_reputation_policy(p_enforce boolean,p_display boolean,p_days integer,p_24 integer,p_72 integer,p_168 integer,p_indef integer,p_reason text,p_request uuid)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.set_reputation_policy(p_enforce,p_display,p_days,p_24,p_72,p_168,p_indef,p_reason,p_request) $fn$;
create or replace function public.v4_channel_admin_reputation(p_seller text,p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.reputation_snapshot(p_seller,p_order) $fn$;
revoke all on function v4_channel_admin_private.active_faults(text),v4_channel_admin_private.pilot_reputation(text),v4_channel_admin_private.record_fault(uuid,text,text,uuid),v4_channel_admin_private.set_reputation_policy(boolean,boolean,integer,integer,integer,integer,integer,text,uuid),v4_channel_admin_private.reputation_snapshot(text,uuid) from public,anon,authenticated,service_role;
revoke all on function public.v4_channel_admin_record_fault(uuid,text,text,uuid),public.v4_channel_admin_set_reputation_policy(boolean,boolean,integer,integer,integer,integer,integer,text,uuid),public.v4_channel_admin_reputation(text,uuid) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.record_fault(uuid,text,text,uuid),v4_channel_admin_private.set_reputation_policy(boolean,boolean,integer,integer,integer,integer,integer,text,uuid),v4_channel_admin_private.reputation_snapshot(text,uuid),public.v4_channel_admin_record_fault(uuid,text,text,uuid),public.v4_channel_admin_set_reputation_policy(boolean,boolean,integer,integer,integer,integer,integer,text,uuid),public.v4_channel_admin_reputation(text,uuid) to authenticated;
commit;
