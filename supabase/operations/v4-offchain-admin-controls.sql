begin;
-- Administrative restrictions govern public listings and unpaid reservations only.
-- Existing pilot funding, delivery, observer, receipt and signing paths are unchanged.
create table if not exists v4_channel_admin_private.restrictions(
 scope text primary key check(scope in ('listing','checkout') or scope ~ '^channel:-[1-9][0-9]{0,19}$' or scope ~ '^seller:[1-9][0-9]{0,19}$'),
 expires_at timestamptz, reason text not null, actor uuid not null, created_at timestamptz not null default clock_timestamp()
);
create table if not exists v4_channel_admin_private.control_audit(
 request_id uuid primary key, actor uuid not null, scope text not null, operation text not null,
 duration_hours integer not null, reason text not null, created_at timestamptz not null default clock_timestamp()
);
create table if not exists v4_channel_admin_private.review_requests(
 request_id uuid primary key, order_id uuid not null references public.v4_offchain_orders(id),
 actor uuid not null, operation text not null check(operation in ('recheck','freeze_review','unfreeze_review','refund_review','settlement_review','extend_review','distribution_review','compensation_review')),
 reason text not null check(length(btrim(reason)) between 5 and 1000), created_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.restrictions enable row level security;
alter table v4_channel_admin_private.control_audit enable row level security;
alter table v4_channel_admin_private.review_requests enable row level security;
revoke all on v4_channel_admin_private.restrictions,v4_channel_admin_private.control_audit,v4_channel_admin_private.review_requests from public,anon,authenticated,service_role;
create index if not exists v4_channel_review_order_idx on v4_channel_admin_private.review_requests(order_id,created_at desc);
create or replace function v4_channel_admin_private.require_aal2()
returns uuid language plpgsql stable security invoker set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_admin();
begin
 if coalesce(auth.jwt()->>'aal','')<>'aal2' then raise exception 'Two-factor authentication required' using errcode='42501';end if;
 return a;
end $fn$;
-- Only a boolean is exposed to service_role; the restriction ledger remains private.
create or replace function v4_channel_admin_private.blocked(p_operation text,p_chat text,p_seller text)
returns boolean language sql stable security definer set search_path='' as $fn$
 select exists(select 1 from v4_channel_admin_private.restrictions r
 where r.scope in (p_operation,'channel:'||p_chat,'seller:'||p_seller)
 and (r.expires_at is null or r.expires_at>now()))
$fn$;
create or replace function v4_channel_admin_private.guard_listing()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.state<>'listed' then return new;end if;
 -- Observer refreshes with identical business terms must remain available.
 if tg_op='UPDATE' then
  if old.state='listed' and row(old.chat_id,old.seller_telegram_id,old.username,old.price_nano,old.payout_wallet)
   is not distinct from row(new.chat_id,new.seller_telegram_id,new.username,new.price_nano,new.payout_wallet) then return new;end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock_shared(41967);
 if v4_channel_admin_private.blocked('listing',new.chat_id,new.seller_telegram_id) then raise exception 'Channel listing restricted';end if;
 return new;
end $fn$;
create or replace function v4_channel_admin_private.guard_reservation()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.state<>'reserved' then return new;end if;
 perform pg_catalog.pg_advisory_xact_lock_shared(41967);
 if v4_channel_admin_private.blocked('checkout',new.chat_id,new.seller_telegram_id) then raise exception 'Channel reservation restricted';end if;
 return new;
end $fn$;
drop trigger if exists v4_channel_admin_guard_listing on public.v4_offchain_channels;
create trigger v4_channel_admin_guard_listing before insert or update on public.v4_offchain_channels for each row execute function v4_channel_admin_private.guard_listing();
drop trigger if exists v4_channel_admin_guard_reservation on public.v4_offchain_orders;
create trigger v4_channel_admin_guard_reservation before insert on public.v4_offchain_orders for each row execute function v4_channel_admin_private.guard_reservation();
create or replace function public.v4_offchain_catalog(p_chat text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select c.chat_id,c.username,c.title,c.price_nano::text as price_nano,c.checked_at,
 (v4_channel_admin_private.blocked('checkout',c.chat_id,c.seller_telegram_id) or exists(select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state='reserved' and o.expires_at>now())) as reserved
 from public.v4_offchain_channels c
 where c.state='listed' and c.checked_at>now()-interval '3 minutes'
 and not v4_channel_admin_private.blocked(null,c.chat_id,c.seller_telegram_id)
 and (p_chat is null or c.chat_id=p_chat)
 order by c.chat_id limit 50 offset greatest(0,least(coalesce(p_offset,0),10000)))x
$fn$;
create or replace function v4_channel_admin_private.set_restriction(p_scope text,p_operation text,p_hours integer,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); existing v4_channel_admin_private.control_audit%rowtype; t timestamptz; expiry timestamptz;
begin
 if p_scope is null or not(p_scope in ('listing','checkout','all_intake') or p_scope ~ '^channel:-[1-9][0-9]{0,19}$' or p_scope ~ '^seller:[1-9][0-9]{0,19}$')
 or p_operation is null or p_operation not in ('restrict','release') or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000
 or p_hours is null or p_hours not in (0,24,72,168) or (p_hours<>0 and (p_scope not like 'seller:%' or p_operation<>'restrict')) then raise exception 'Invalid restriction';end if;
 -- Lock a channel before the global gate to preserve channel -> gate lock order.
 if p_scope like 'channel:%' then
  perform 1 from public.v4_offchain_channels where chat_id=substring(p_scope from 9) for update;
  if not found then raise exception 'Unknown channel';end if;
 elsif p_scope like 'seller:%' then
  -- Retain a concrete seller row through the gate. Same channel -> gate lock order.
  perform 1 from public.v4_offchain_channels where seller_telegram_id=substring(p_scope from 8) order by chat_id limit 1 for share;
  if not found then raise exception 'Unknown seller';end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(41967);
 if v4_channel_admin_private.require_aal2() is distinct from a then raise exception 'Administrator changed' using errcode='42501';end if;
 if p_scope like 'seller:%' and not exists(select 1 from public.v4_offchain_channels where seller_telegram_id=substring(p_scope from 8)) then raise exception 'Unknown seller';end if;
 t:=clock_timestamp();
 select * into existing from v4_channel_admin_private.control_audit where request_id=p_request;
 if found then
  if row(existing.actor,existing.scope,existing.operation,existing.duration_hours,existing.reason) is distinct from row(a,p_scope,p_operation,p_hours,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 expiry:=case when p_hours=0 then null else t+make_interval(hours=>p_hours) end;
 if p_operation='restrict' then
  insert into v4_channel_admin_private.restrictions(scope,expires_at,reason,actor,created_at)
  select s,expiry,btrim(p_reason),a,t from unnest(case when p_scope='all_intake' then array['listing','checkout'] else array[p_scope] end) s
  on conflict(scope) do update set expires_at=excluded.expires_at,reason=excluded.reason,actor=excluded.actor,created_at=excluded.created_at;
  if p_scope like 'channel:%' then
   update public.v4_offchain_channels set state='delisted',reason='admin_delisted',revision=gen_random_uuid(),updated_at=t
   where chat_id=substring(p_scope from 9) and state='listed';
  end if;
 else
  delete from v4_channel_admin_private.restrictions where scope=any(case when p_scope='all_intake' then array['listing','checkout'] else array[p_scope] end);
 end if;
 insert into v4_channel_admin_private.control_audit values(p_request,a,p_scope,p_operation,p_hours,btrim(p_reason),t);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.control_snapshot()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.require_admin();
 return jsonb_build_object('restrictions',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.restrictions where expires_at is null or expires_at>now() order by created_at desc limit 200)r),
 'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.control_audit order by created_at desc limit 100)a));
end $fn$;
create or replace function v4_channel_admin_private.request_review(p_order uuid,p_operation text,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); existing v4_channel_admin_private.review_requests%rowtype; st text;
begin
 if p_order is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 or p_operation is null or p_operation not in ('recheck','freeze_review','unfreeze_review','refund_review','settlement_review','extend_review','distribution_review','compensation_review') then raise exception 'Invalid review';end if;
 -- Order and delivery follow the same lock order as reviewed dispatch.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Unknown order';end if;
 perform 1 from public.v4_offchain_delivery where order_id=p_order for update;
 if v4_channel_admin_private.require_aal2() is distinct from a then raise exception 'Administrator changed' using errcode='42501';end if;
 select * into existing from v4_channel_admin_private.review_requests where request_id=p_request;
 if found then
  if row(existing.actor,existing.order_id,existing.operation,existing.reason) is distinct from row(a,p_order,p_operation,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 select coalesce(d.state,o.state) into st from public.v4_offchain_orders o left join public.v4_offchain_delivery d on d.order_id=o.id where o.id=p_order;
 if not found then raise exception 'Unknown order';end if;
 if p_operation not in ('recheck','compensation_review') and st not in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed') then raise exception 'Order is not an open funded delivery';end if;
 insert into v4_channel_admin_private.review_requests values(p_request,p_order,a,p_operation,btrim(p_reason),clock_timestamp());
 return true;
end $fn$;
create or replace function v4_channel_admin_private.review_snapshot(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.require_admin();
 return (select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc),'[]'::jsonb) from (select * from v4_channel_admin_private.review_requests where order_id=p_order order by created_at desc limit 100)r);
end $fn$;
create or replace function public.v4_channel_admin_set_restriction(p_scope text,p_operation text,p_hours integer,p_reason text,p_request uuid)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.set_restriction(p_scope,p_operation,p_hours,p_reason,p_request) $fn$;
create or replace function public.v4_channel_admin_control_snapshot()
returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.control_snapshot() $fn$;
create or replace function public.v4_channel_admin_request_review(p_order uuid,p_operation text,p_reason text,p_request uuid)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.request_review(p_order,p_operation,p_reason,p_request) $fn$;
create or replace function public.v4_channel_admin_review_snapshot(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.review_snapshot(p_order) $fn$;
revoke all on function v4_channel_admin_private.require_aal2(),v4_channel_admin_private.blocked(text,text,text),v4_channel_admin_private.guard_listing(),v4_channel_admin_private.guard_reservation(),v4_channel_admin_private.set_restriction(text,text,integer,text,uuid),v4_channel_admin_private.control_snapshot(),v4_channel_admin_private.request_review(uuid,text,text,uuid),v4_channel_admin_private.review_snapshot(uuid) from public,anon,authenticated,service_role;
grant usage on schema v4_channel_admin_private to service_role;
grant execute on function v4_channel_admin_private.blocked(text,text,text) to service_role;
grant execute on function v4_channel_admin_private.set_restriction(text,text,integer,text,uuid),v4_channel_admin_private.control_snapshot(),v4_channel_admin_private.request_review(uuid,text,text,uuid),v4_channel_admin_private.review_snapshot(uuid) to authenticated;
revoke all on function public.v4_channel_admin_set_restriction(text,text,integer,text,uuid),public.v4_channel_admin_control_snapshot(),public.v4_channel_admin_request_review(uuid,text,text,uuid),public.v4_channel_admin_review_snapshot(uuid) from public,anon,service_role,authenticated;
grant execute on function public.v4_channel_admin_set_restriction(text,text,integer,text,uuid),public.v4_channel_admin_control_snapshot(),public.v4_channel_admin_request_review(uuid,text,text,uuid),public.v4_channel_admin_review_snapshot(uuid) to authenticated;
commit;
