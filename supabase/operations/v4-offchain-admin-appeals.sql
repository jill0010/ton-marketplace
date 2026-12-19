begin;
-- Customer submissions and non-financial arbitration decisions. No custody changes.
create table if not exists v4_channel_admin_private.appeals(
 id uuid primary key, order_id uuid not null references public.v4_offchain_orders(id),
 telegram_id text not null, side text not null check(side in ('buyer','seller')),
 message text not null check(length(btrim(message)) between 5 and 2000),
 image_jpeg bytea check(image_jpeg is null or octet_length(image_jpeg) between 5 and 180000),
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists v4_channel_appeals_order_idx on v4_channel_admin_private.appeals(order_id,created_at desc);
create table if not exists v4_channel_admin_private.appeal_decisions(
 appeal_id uuid primary key references v4_channel_admin_private.appeals(id),
 request_id uuid not null unique, actor uuid not null,
 outcome text not null check(outcome in ('accepted','rejected')),
 message text not null check(length(btrim(message)) between 5 and 2000),
 created_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.appeals enable row level security;
alter table v4_channel_admin_private.appeal_decisions enable row level security;
revoke all on v4_channel_admin_private.appeals,v4_channel_admin_private.appeal_decisions from public,anon,authenticated,service_role;
-- Only the existing verified Telegram Edge session may invoke this helper.
create or replace function v4_channel_admin_private.appeal_identity(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns text language plpgsql security invoker set search_path='' as $fn$
declare side text;
begin
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Appeal identity unavailable' using errcode='42501';end if;
 select case when o.buyer_telegram_id=p_id then 'buyer' else 'seller' end into side
 from public.v4_offchain_orders o join public.v4_offchain_delivery d on d.order_id=o.id
 where o.id=p_order and (o.buyer_telegram_id=p_id or o.seller_telegram_id=p_id) for update of o;
 if not found then raise exception 'Appeal order unavailable' using errcode='42501';end if;
 return side;
end $fn$;
create or replace function v4_channel_admin_private.submit_appeal(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid,p_request uuid,p_message text,p_image text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare s text; im bytea; old v4_channel_admin_private.appeals%rowtype;
begin
 s:=v4_channel_admin_private.appeal_identity(p_actor,p_session,p_id,p_verified_at,p_order);
 if p_request is null or p_message is null or length(btrim(p_message)) not between 5 and 2000 then raise exception 'Invalid appeal';end if;
 if p_image is not null then
  if length(p_image)>240000 or p_image !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Invalid JPEG evidence';end if;
  im:=decode(p_image,'base64');
  if octet_length(im) not between 5 and 180000 or substring(im from 1 for 3)<>decode('ffd8ff','hex') or substring(im from octet_length(im)-1 for 2)<>decode('ffd9','hex') then raise exception 'Invalid JPEG evidence';end if;
 end if;
 select * into old from v4_channel_admin_private.appeals where id=p_request;
 if found then
  if row(old.order_id,old.telegram_id,old.message,old.image_jpeg) is distinct from row(p_order,p_id,btrim(p_message),im) then raise exception 'Request conflict';end if;
  return true;
 end if;
 if (select count(*) from v4_channel_admin_private.appeals where order_id=p_order and telegram_id=p_id)>=3 then raise exception 'Appeal limit';end if;
 insert into v4_channel_admin_private.appeals(id,order_id,telegram_id,side,message,image_jpeg) values(p_request,p_order,p_id,s,btrim(p_message),im);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.appeal_rows(p_order uuid,p_id text)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) from (
 select a.id,a.side,a.message,a.created_at,case when a.image_jpeg is null then null else replace(encode(a.image_jpeg,'base64'),chr(10),'') end as image_base64,
 d.outcome,d.message as decision_message,d.created_at as decided_at
 from v4_channel_admin_private.appeals a left join v4_channel_admin_private.appeal_decisions d on d.appeal_id=a.id
 where a.order_id=p_order and (p_id is null or a.telegram_id=p_id)
 order by a.created_at desc,a.id limit 6)x
$fn$;
create or replace function v4_channel_admin_private.customer_appeals(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.appeal_identity(p_actor,p_session,p_id,p_verified_at,p_order);
 return v4_channel_admin_private.appeal_rows(p_order,p_id);
end $fn$;
create or replace function v4_channel_admin_private.admin_appeals(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform v4_channel_admin_private.require_admin();
 return v4_channel_admin_private.appeal_rows(p_order,null);
end $fn$;
create or replace function v4_channel_admin_private.decide_appeal(p_order uuid,p_appeal uuid,p_request uuid,p_outcome text,p_message text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_aal2(); old v4_channel_admin_private.appeal_decisions%rowtype;
begin
 if p_order is null or p_appeal is null or p_request is null or p_outcome is null or p_outcome not in ('accepted','rejected') or p_message is null or length(btrim(p_message)) not between 5 and 2000 then raise exception 'Invalid decision';end if;
 -- Lock parent first, then exact child. Do not disclose another order's appeal.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 perform 1 from v4_channel_admin_private.appeals where id=p_appeal and order_id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 select * into old from v4_channel_admin_private.appeal_decisions where appeal_id=p_appeal;
 if found then
  if row(old.request_id,old.actor,old.outcome,old.message) is distinct from row(p_request,a,p_outcome,btrim(p_message)) then raise exception 'Appeal already decided';end if;
  return true;
 end if;
 insert into v4_channel_admin_private.appeal_decisions(appeal_id,request_id,actor,outcome,message) values(p_appeal,p_request,a,p_outcome,btrim(p_message));
 return true;
end $fn$;
create or replace function public.v4_offchain_submit_appeal(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid,p_request uuid,p_message text,p_image text)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.submit_appeal(p_actor,p_session,p_id,p_verified_at,p_order,p_request,p_message,p_image) $fn$;
create or replace function public.v4_offchain_customer_appeals(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns jsonb language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.customer_appeals(p_actor,p_session,p_id,p_verified_at,p_order) $fn$;
create or replace function public.v4_channel_admin_appeals(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$ select v4_channel_admin_private.admin_appeals(p_order) $fn$;
create or replace function public.v4_channel_admin_decide_appeal(p_order uuid,p_appeal uuid,p_request uuid,p_outcome text,p_message text)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.decide_appeal(p_order,p_appeal,p_request,p_outcome,p_message) $fn$;
revoke all on function v4_channel_admin_private.appeal_identity(uuid,uuid,text,timestamptz,uuid),v4_channel_admin_private.appeal_rows(uuid,text),v4_channel_admin_private.submit_appeal(uuid,uuid,text,timestamptz,uuid,uuid,text,text),v4_channel_admin_private.customer_appeals(uuid,uuid,text,timestamptz,uuid),v4_channel_admin_private.admin_appeals(uuid),v4_channel_admin_private.decide_appeal(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
revoke all on function public.v4_offchain_submit_appeal(uuid,uuid,text,timestamptz,uuid,uuid,text,text),public.v4_offchain_customer_appeals(uuid,uuid,text,timestamptz,uuid),public.v4_channel_admin_appeals(uuid),public.v4_channel_admin_decide_appeal(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.submit_appeal(uuid,uuid,text,timestamptz,uuid,uuid,text,text),v4_channel_admin_private.customer_appeals(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_submit_appeal(uuid,uuid,text,timestamptz,uuid,uuid,text,text),public.v4_offchain_customer_appeals(uuid,uuid,text,timestamptz,uuid) to service_role;
grant execute on function v4_channel_admin_private.admin_appeals(uuid),v4_channel_admin_private.decide_appeal(uuid,uuid,uuid,text,text),public.v4_channel_admin_appeals(uuid),public.v4_channel_admin_decide_appeal(uuid,uuid,uuid,text,text) to authenticated;

create or replace function v4_channel_admin_private.snapshot(p_kind text,p_filter text,p_query text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; q text:=lower(btrim(coalesce(p_query,'')));
begin
 perform v4_channel_admin_private.require_admin();
 if p_kind is null or p_kind not in ('orders','channels') or p_offset is null or p_offset<0 or p_offset>1000000 or length(q)>128 or p_filter is null or length(p_filter)>40 then
  raise exception 'Invalid query';
 end if;
 if p_kind='channels' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc,x.chat_id),'[]'::jsonb) into result from (
   select c.chat_id,c.username,c.title,c.state,c.seller_telegram_id,c.price_nano::text,c.checked_at,c.updated_at,c.reason
   from public.v4_offchain_channels c
   where (p_filter='all' or c.state=p_filter) and (q='' or strpos(lower(concat_ws(' ',c.chat_id,c.username,c.title,c.seller_telegram_id)),q)>0)
   order by c.updated_at desc,c.chat_id limit 51 offset p_offset
  ) x;
 else
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result from (
   select o.id,o.chat_id,o.username,o.buyer_telegram_id,o.seller_telegram_id,o.recipient_username,o.recipient_telegram_id,
   o.buyer_wallet,o.seller_wallet,o.price_nano::text,o.reserve_nano::text,o.fee_bps,o.created_at,o.expires_at,
   coalesce(d.state,case when o.state='reserved' and o.expires_at<=now() then 'expired' else o.state end) as state,
   d.network_global_id,d.vault,d.payment_tx_hash,d.payment_evidence_hash,d.funded_at,d.observation,d.observed_at,
   d.cancellation_requested_at,d.cancellation_notice_at,d.recipient_seen_at,
   s.dispatch_tx_hash as settlement_tx_hash,s.seller_tx_hash,s.buyer_tx_hash as settlement_buyer_tx_hash,s.evidence_hash as settlement_evidence_hash,s.settled_at,
   r.dispatch_tx_hash as refund_tx_hash,r.buyer_tx_hash as refund_buyer_tx_hash,r.evidence_hash as refund_evidence_hash,r.refunded_at,
   (exists(select 1 from v4_channel_admin_private.appeals a where a.order_id=o.id and not exists(select 1 from v4_channel_admin_private.appeal_decisions k where k.appeal_id=a.id))) as has_pending_appeal,
   (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner')))) as needs_review
   from public.v4_offchain_orders o left join public.v4_offchain_delivery d on d.order_id=o.id
   left join public.v4_offchain_testnet_settlements s on s.order_id=o.id
   left join public.v4_offchain_testnet_refunds r on r.order_id=o.id
   where (p_filter='all' or (p_filter='appeals' and exists(select 1 from v4_channel_admin_private.appeals a where a.order_id=o.id and not exists(select 1 from v4_channel_admin_private.appeal_decisions k where k.appeal_id=a.id))) or (p_filter='exceptions' and (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner'))))) or
    p_filter=coalesce(d.state,case when o.state='reserved' and o.expires_at<=now() then 'expired' else o.state end))
   and (q='' or strpos(lower(concat_ws(' ',o.id::text,o.chat_id,o.username,o.buyer_telegram_id,o.seller_telegram_id,o.recipient_username,o.buyer_wallet,o.seller_wallet,d.vault,d.payment_tx_hash,s.dispatch_tx_hash,r.dispatch_tx_hash)),q)>0)
   order by o.created_at desc,o.id limit 51 offset p_offset
  ) x;
 end if;
 return jsonb_build_object('items',result,'observed_at',now());
end $$;

-- Legacy signatures are explicitly sealed; no parentless compatibility path.
create or replace function v4_channel_admin_private.decide_appeal(p_appeal uuid,p_request uuid,p_outcome text,p_message text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
begin raise exception 'Parent order required' using errcode='42501';end $fn$;
create or replace function public.v4_channel_admin_decide_appeal(p_appeal uuid,p_request uuid,p_outcome text,p_message text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
begin raise exception 'Parent order required' using errcode='42501';end $fn$;
revoke all on function v4_channel_admin_private.decide_appeal(uuid,uuid,text,text),public.v4_channel_admin_decide_appeal(uuid,uuid,text,text) from public,anon,authenticated,service_role;
commit;
