begin;
create table if not exists v4_channel_admin_private.trade_policy(
 singleton boolean primary key default true check(singleton),
 min_price_nano bigint not null default 1 check(min_price_nano between 1 and 999999999999999999),
 fee_bps integer not null default 0 check(fee_bps between 0 and 500),
 revision uuid not null default gen_random_uuid()
);
insert into v4_channel_admin_private.trade_policy(singleton) values(true) on conflict do nothing;
create table if not exists v4_channel_admin_private.trade_policy_audit(
 request_id uuid primary key, actor uuid not null, old_policy jsonb not null, new_policy jsonb not null,
 reason text not null check(length(btrim(reason)) between 5 and 1000), created_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.trade_policy enable row level security;
alter table v4_channel_admin_private.trade_policy_audit enable row level security;
revoke all on v4_channel_admin_private.trade_policy,v4_channel_admin_private.trade_policy_audit from public,anon,authenticated,service_role;
create or replace function v4_channel_admin_private.minimum_price()
returns bigint language sql stable security definer set search_path='' as $fn$
 select min_price_nano from v4_channel_admin_private.trade_policy where singleton
$fn$;
create or replace function v4_channel_admin_private.guard_listing()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.state<>'listed' then return new;end if;
 if tg_op='UPDATE' then
  if old.state='listed' and row(old.chat_id,old.seller_telegram_id,old.username,old.price_nano,old.payout_wallet)
   is not distinct from row(new.chat_id,new.seller_telegram_id,new.username,new.price_nano,new.payout_wallet) then return new;end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock_shared(41967);
 if v4_channel_admin_private.blocked('listing',new.chat_id,new.seller_telegram_id) then raise exception 'Channel listing restricted';end if;
 if new.price_nano is null or new.price_nano<v4_channel_admin_private.minimum_price() then raise exception 'Channel price below minimum';end if;
 return new;
end $fn$;
create or replace function v4_channel_admin_private.guard_reservation()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare p v4_channel_admin_private.trade_policy%rowtype;
begin
 -- Independently approved testnet pilot remains zero fee and unchanged.
 if new.state<>'reserved' then return new;end if;
 perform pg_catalog.pg_advisory_xact_lock_shared(41967);
 if v4_channel_admin_private.blocked('checkout',new.chat_id,new.seller_telegram_id) then raise exception 'Channel reservation restricted';end if;
 select * into strict p from v4_channel_admin_private.trade_policy where singleton;
 if new.price_nano<p.min_price_nano then raise exception 'Channel price below minimum';end if;
 new.fee_bps:=p.fee_bps;
 return new;
end $fn$;
create or replace function v4_channel_admin_private.immutable_trade_fee()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 if new.fee_bps is distinct from old.fee_bps then raise exception 'Order fee is immutable';end if;
 return new;
end $fn$;
drop trigger if exists v4_channel_admin_immutable_fee on public.v4_offchain_orders;
create trigger v4_channel_admin_immutable_fee before update on public.v4_offchain_orders for each row execute function v4_channel_admin_private.immutable_trade_fee();
create or replace function public.v4_offchain_catalog(p_chat text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select c.chat_id,c.username,c.title,c.price_nano::text as price_nano,c.checked_at,
 (v4_channel_admin_private.blocked('checkout',c.chat_id,c.seller_telegram_id) or exists(select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state='reserved' and o.expires_at>now())) as reserved
 from public.v4_offchain_channels c
 where c.state='listed' and c.checked_at>now()-interval '3 minutes'
 and c.price_nano>=v4_channel_admin_private.minimum_price()
 and not v4_channel_admin_private.blocked(null,c.chat_id,c.seller_telegram_id)
 and (p_chat is null or c.chat_id=p_chat)
 order by c.chat_id limit 50 offset greatest(0,least(coalesce(p_offset,0),10000)))x
$fn$;
create or replace function v4_channel_admin_private.trade_snapshot()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.require_admin();
 return jsonb_build_object('policy',(select jsonb_build_object('min_price_nano',p.min_price_nano::text,'fee_bps',p.fee_bps,'revision',p.revision) from v4_channel_admin_private.trade_policy p where singleton),
 'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.trade_policy_audit order by created_at desc limit 30)a));
end $fn$;
create or replace function v4_channel_admin_private.set_trade_policy(p_min text,p_fee integer,p_revision uuid,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); p v4_channel_admin_private.trade_policy%rowtype; old v4_channel_admin_private.trade_policy_audit%rowtype; j jsonb;
begin
 if p_min is null or p_min !~ '^[1-9][0-9]{0,17}$' or p_fee is null or p_fee not between 0 and 500 or p_revision is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid trade policy';end if;
 perform pg_catalog.pg_advisory_xact_lock(41967);
 select * into old from v4_channel_admin_private.trade_policy_audit where request_id=p_request;
 if found then
  if old.actor is distinct from a or old.new_policy->>'min_price_nano' is distinct from p_min or (old.new_policy->>'fee_bps')::integer is distinct from p_fee or old.old_policy->>'revision' is distinct from p_revision::text or old.reason is distinct from btrim(p_reason) then raise exception 'Request conflict';end if;
  return true;
 end if;
 select * into strict p from v4_channel_admin_private.trade_policy where singleton for update;
 if p.revision is distinct from p_revision then raise exception 'Trade policy changed; refresh';end if;
 update v4_channel_admin_private.trade_policy set min_price_nano=p_min::bigint,fee_bps=p_fee,revision=gen_random_uuid() where singleton
 returning jsonb_build_object('min_price_nano',min_price_nano::text,'fee_bps',fee_bps,'revision',revision) into j;
 insert into v4_channel_admin_private.trade_policy_audit(request_id,actor,old_policy,new_policy,reason) values(p_request,a,jsonb_build_object('min_price_nano',p.min_price_nano::text,'fee_bps',p.fee_bps,'revision',p.revision),j,btrim(p_reason));
 return true;
end $fn$;
create or replace function public.v4_channel_admin_trade_snapshot()
returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.trade_snapshot() $fn$;
create or replace function public.v4_channel_admin_set_trade_policy(p_min text,p_fee integer,p_revision uuid,p_reason text,p_request uuid)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.set_trade_policy(p_min,p_fee,p_revision,p_reason,p_request) $fn$;
revoke all on function v4_channel_admin_private.minimum_price(),v4_channel_admin_private.immutable_trade_fee(),v4_channel_admin_private.trade_snapshot(),v4_channel_admin_private.set_trade_policy(text,integer,uuid,text,uuid),public.v4_channel_admin_trade_snapshot(),public.v4_channel_admin_set_trade_policy(text,integer,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.minimum_price() to service_role;
grant execute on function v4_channel_admin_private.trade_snapshot(),v4_channel_admin_private.set_trade_policy(text,integer,uuid,text,uuid),public.v4_channel_admin_trade_snapshot(),public.v4_channel_admin_set_trade_policy(text,integer,uuid,text,uuid) to authenticated;

-- Separate notification queue. Never changes cancellation notices, deadlines,
-- observations, or receipt state. Payload excludes user evidence and free text.
create table if not exists v4_channel_admin_private.customer_notices(
 event_id uuid primary key, order_id uuid not null references public.v4_offchain_orders(id),
 recipient_id text not null check(recipient_id ~ '^[1-9][0-9]{0,19}$'),
 kind text not null check(kind in ('appeal_received','appeal_accepted','appeal_rejected','seller_fault','fault_corrected')),
 created_at timestamptz not null default clock_timestamp(), next_attempt_at timestamptz not null default clock_timestamp(),
 attempts integer not null default 0 check(attempts between 0 and 8),
 lease_id uuid, lease_until timestamptz, sent_at timestamptz,
 check((lease_id is null)=(lease_until is null))
);
alter table v4_channel_admin_private.customer_notices enable row level security;
revoke all on v4_channel_admin_private.customer_notices from public,anon,authenticated,service_role;
create index if not exists v4_channel_customer_notice_due on v4_channel_admin_private.customer_notices(order_id,next_attempt_at) where sent_at is null and attempts<8;
create or replace function v4_channel_admin_private.enqueue_customer_notice()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare a v4_channel_admin_private.appeals%rowtype;
begin
 if tg_table_name='appeals' then
  insert into v4_channel_admin_private.customer_notices(event_id,order_id,recipient_id,kind) values(new.id,new.order_id,new.telegram_id,'appeal_received');
 elsif tg_table_name='appeal_decisions' then
  select * into strict a from v4_channel_admin_private.appeals where id=new.appeal_id;
  insert into v4_channel_admin_private.customer_notices(event_id,order_id,recipient_id,kind) values(new.request_id,a.order_id,a.telegram_id,'appeal_'||new.outcome);
 elsif tg_table_name='fault_events' then
  insert into v4_channel_admin_private.customer_notices(event_id,order_id,recipient_id,kind) values(new.request_id,new.order_id,new.seller_id,case when new.verdict='seller_fault' then 'seller_fault' else 'fault_corrected' end);
 else raise exception 'Unsupported notification source';end if;
 return new;
end $fn$;
-- Namespaced event key avoids collisions between independent request ID domains.
alter table v4_channel_admin_private.customer_notices drop constraint if exists customer_notices_pkey;
alter table v4_channel_admin_private.customer_notices add primary key(event_id,kind);
drop trigger if exists v4_channel_appeal_notice on v4_channel_admin_private.appeals;
create trigger v4_channel_appeal_notice after insert on v4_channel_admin_private.appeals for each row execute function v4_channel_admin_private.enqueue_customer_notice();
drop trigger if exists v4_channel_appeal_decision_notice on v4_channel_admin_private.appeal_decisions;
create trigger v4_channel_appeal_decision_notice after insert on v4_channel_admin_private.appeal_decisions for each row execute function v4_channel_admin_private.enqueue_customer_notice();
drop trigger if exists v4_channel_fault_notice on v4_channel_admin_private.fault_events;
create trigger v4_channel_fault_notice after insert on v4_channel_admin_private.fault_events for each row execute function v4_channel_admin_private.enqueue_customer_notice();
create or replace function v4_channel_admin_private.claim_customer_notice(p_order uuid,p_allowed text[])
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare n v4_channel_admin_private.customer_notices%rowtype;
begin
 if p_order is null or p_allowed is null or cardinality(p_allowed) not between 1 and 100 then return null;end if;
 select * into n from v4_channel_admin_private.customer_notices q
 where q.order_id=p_order and q.recipient_id=any(p_allowed) and q.sent_at is null and q.attempts<8 and q.next_attempt_at<=clock_timestamp()
 and (q.lease_until is null or q.lease_until<=clock_timestamp())
 order by q.created_at,q.event_id,q.kind for update skip locked limit 1;
 if not found then return null;end if;
 update v4_channel_admin_private.customer_notices set lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes',attempts=attempts+1
 where event_id=n.event_id and kind=n.kind returning * into n;
 return jsonb_build_object('event_id',n.event_id,'kind',n.kind,'order_id',n.order_id,'recipient_id',n.recipient_id,'lease_id',n.lease_id);
end $fn$;
create or replace function v4_channel_admin_private.finish_customer_notice(p_event uuid,p_kind text,p_lease uuid,p_sent boolean)
returns boolean language plpgsql security definer set search_path='' as $fn$
begin
 if p_sent is null or p_lease is null then return false;end if;
 update v4_channel_admin_private.customer_notices set sent_at=case when p_sent then clock_timestamp() else null end,
 next_attempt_at=clock_timestamp()+interval '5 minutes',lease_id=null,lease_until=null
 where event_id=p_event and kind=p_kind and lease_id=p_lease and lease_until>clock_timestamp() and sent_at is null;
 return found;
end $fn$;
create or replace function public.v4_channel_claim_customer_notice(p_order uuid,p_allowed text[])
returns jsonb language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.claim_customer_notice(p_order,p_allowed) $fn$;
create or replace function public.v4_channel_finish_customer_notice(p_event uuid,p_kind text,p_lease uuid,p_sent boolean)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.finish_customer_notice(p_event,p_kind,p_lease,p_sent) $fn$;
revoke all on function v4_channel_admin_private.enqueue_customer_notice(),v4_channel_admin_private.claim_customer_notice(uuid,text[]),v4_channel_admin_private.finish_customer_notice(uuid,text,uuid,boolean),public.v4_channel_claim_customer_notice(uuid,text[]),public.v4_channel_finish_customer_notice(uuid,text,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.claim_customer_notice(uuid,text[]),v4_channel_admin_private.finish_customer_notice(uuid,text,uuid,boolean),public.v4_channel_claim_customer_notice(uuid,text[]),public.v4_channel_finish_customer_notice(uuid,text,uuid,boolean) to service_role;
commit;
