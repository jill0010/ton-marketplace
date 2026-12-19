begin;
-- Narrow administrator projection. No payout, signing, order-state or observer writes.
create schema if not exists v4_channel_admin_private;
revoke all on schema v4_channel_admin_private from public,anon,service_role;
grant usage on schema v4_channel_admin_private to authenticated;
create table if not exists v4_channel_admin_private.notes(
 request_id uuid primary key, order_id uuid not null references public.v4_offchain_orders(id),
 actor uuid not null, reason text not null check(length(btrim(reason)) between 5 and 1000),
 created_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.notes enable row level security;
revoke all on v4_channel_admin_private.notes from public,anon,authenticated,service_role;
create index if not exists v4_channel_admin_notes_order_idx on v4_channel_admin_private.notes(order_id,created_at desc);
create or replace function v4_channel_admin_private.require_admin()
returns uuid language plpgsql stable security invoker set search_path='' as $$
begin
 if auth.uid() is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then
  raise exception 'Administrator required' using errcode='42501';
 end if;
 return auth.uid();
end $$;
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
   (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner')))) as needs_review
   from public.v4_offchain_orders o left join public.v4_offchain_delivery d on d.order_id=o.id
   left join public.v4_offchain_testnet_settlements s on s.order_id=o.id
   left join public.v4_offchain_testnet_refunds r on r.order_id=o.id
   where (p_filter='all' or (p_filter='exceptions' and (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner'))))) or
    p_filter=coalesce(d.state,case when o.state='reserved' and o.expires_at<=now() then 'expired' else o.state end))
   and (q='' or strpos(lower(concat_ws(' ',o.id::text,o.chat_id,o.username,o.buyer_telegram_id,o.seller_telegram_id,o.recipient_username,o.buyer_wallet,o.seller_wallet,d.vault,d.payment_tx_hash,s.dispatch_tx_hash,r.dispatch_tx_hash)),q)>0)
   order by o.created_at desc,o.id limit 51 offset p_offset
  ) x;
 end if;
 return jsonb_build_object('items',result,'observed_at',now());
end $$;
create or replace function v4_channel_admin_private.order_notes(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform v4_channel_admin_private.require_admin();
 return (select coalesce(jsonb_agg(to_jsonb(n) order by n.created_at desc,n.request_id),'[]'::jsonb)
 from (select request_id,actor,reason,created_at from v4_channel_admin_private.notes where order_id=p_order order by created_at desc,request_id limit 100)n);
end $$;
create or replace function v4_channel_admin_private.add_note(p_order uuid,p_request uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a uuid:=v4_channel_admin_private.require_admin(); existing v4_channel_admin_private.notes%rowtype;
begin
 if p_order is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid audit note'; end if;
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 if v4_channel_admin_private.require_admin() is distinct from a then raise exception 'Administrator changed' using errcode='42501';end if;
 insert into v4_channel_admin_private.notes(request_id,order_id,actor,reason) values(p_request,p_order,a,btrim(p_reason)) on conflict(request_id) do nothing;
 select * into strict existing from v4_channel_admin_private.notes where request_id=p_request;
 if existing.order_id is distinct from p_order or existing.actor is distinct from a or existing.reason is distinct from btrim(p_reason) then raise exception 'Request conflict';end if;
 return true;
end $$;
-- Exposed wrappers are invokers; private implementations verify auth.uid() again.
create or replace function public.v4_channel_admin_snapshot(p_kind text,p_filter text,p_query text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$ select v4_channel_admin_private.snapshot(p_kind,p_filter,p_query,p_offset) $$;
create or replace function public.v4_channel_admin_notes(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $$ select v4_channel_admin_private.order_notes(p_order) $$;
create or replace function public.v4_channel_admin_add_note(p_order uuid,p_request uuid,p_reason text)
returns boolean language sql security invoker set search_path='' as $$ select v4_channel_admin_private.add_note(p_order,p_request,p_reason) $$;
revoke all on all functions in schema v4_channel_admin_private from public,anon,service_role,authenticated;
grant execute on function v4_channel_admin_private.snapshot(text,text,text,integer),v4_channel_admin_private.order_notes(uuid),v4_channel_admin_private.add_note(uuid,uuid,text) to authenticated;
revoke all on function public.v4_channel_admin_snapshot(text,text,text,integer),public.v4_channel_admin_notes(uuid),public.v4_channel_admin_add_note(uuid,uuid,text) from public,anon,service_role,authenticated;
grant execute on function public.v4_channel_admin_snapshot(text,text,text,integer),public.v4_channel_admin_notes(uuid),public.v4_channel_admin_add_note(uuid,uuid,text) to authenticated;
commit;
