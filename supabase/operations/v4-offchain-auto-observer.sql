begin;
-- The authenticated observer may query one enrolled, funded Testnet order.
-- This does not change public listings, admit payment or authorize settlement.
create function public.v4_offchain_delivery_due_for_pilot(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (
 select d.order_id,d.chat_id,d.revision,o.username,o.seller_telegram_id,o.recipient_telegram_id
 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=d.chat_id
 where d.order_id=p_order and d.network_global_id=-3 and p.network_global_id=-3 and o.state='pilot_locked'
 and d.state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed')
 and (d.observed_at is null or d.observed_at<now()-interval '1 minute')
 and o.seller_telegram_id=p.seller_id and o.buyer_telegram_id=p.buyer_id and o.recipient_telegram_id=p.recipient_id
 ) x
$$;
revoke all on function public.v4_offchain_delivery_due_for_pilot(uuid) from public,anon,authenticated;
grant execute on function public.v4_offchain_delivery_due_for_pilot(uuid) to service_role;
commit;
