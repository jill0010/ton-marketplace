begin;
-- Only the owner can admit funded delivery rows. The service-role cancellation
-- and notice functions consume that admitted ledger, never the private payment
-- intent table. Owner-only refund closure still rechecks original payment.
create or replace function public.v4_offchain_request_pilot_cancel(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=d.chat_id
 where d.order_id=p_order and d.network_global_id=-3 and p.network_global_id=-3
 and o.state='pilot_locked' and o.buyer_telegram_id=p_id and p.buyer_id=p_id
 and o.seller_telegram_id=p.seller_id and o.recipient_telegram_id=p.recipient_id
 and d.recipient_seen_at is null and d.state in ('awaiting_delivery','cancel_review')) then return false;end if;
 return public.v4_offchain_request_delivery_cancel(p_actor,p_session,p_id,p_verified_at,p_order);
end $$;
create or replace function public.v4_offchain_claim_pilot_cancel_notice(p_order uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare n public.v4_offchain_delivery_notices%rowtype; payload jsonb;
begin
 select q.* into n from public.v4_offchain_delivery_notices q
 join public.v4_offchain_delivery d on d.order_id=q.order_id
 join public.v4_offchain_orders o on o.id=d.order_id
 join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=d.chat_id
 where q.order_id=p_order and q.kind='cancel' and q.sent_at is null and q.attempts<10
 and (q.lease_until is null or q.lease_until<clock_timestamp())
 and d.network_global_id=-3 and p.network_global_id=-3
 and o.state='pilot_locked'
 and o.seller_telegram_id=p.seller_id and o.buyer_telegram_id=p.buyer_id and o.recipient_telegram_id=p.recipient_id
 and d.state in ('cancel_review','disputed') and d.recipient_seen_at is null
 and d.cancellation_requested_at>=d.funded_at+interval '24 hours'
 and d.cancellation_notice_at is null
 for update of q skip locked;
 if not found then return null;end if;
 update public.v4_offchain_delivery_notices set lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes',attempts=attempts+1
 where order_id=p_order and kind='cancel' returning * into n;
 select jsonb_build_object('order_id',n.order_id,'kind',n.kind,'lease_id',n.lease_id,'seller_id',o.seller_telegram_id,'username',o.username,'recipient',o.recipient_username)
 into payload from public.v4_offchain_orders o where o.id=p_order;
 return payload;
end $$;

commit;
