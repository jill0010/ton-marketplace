begin;
-- Preserve existing narrow observer privilege; use only immutable admitted funding.
create or replace function v4_channel_admin_private.timeout_cancel(p_order uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare d public.v4_offchain_delivery%rowtype; o public.v4_offchain_orders%rowtype; t timestamptz;
begin
 select * into o from public.v4_offchain_orders where id=p_order;
 if not found or o.state<>'pilot_locked' then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(o.buyer_telegram_id,41964));
 -- Same order/delivery lock sequence as agreement approval. Serializes
 -- with voluntary cancel, ownership changes, and extension approval.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 select * into d from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 t:=clock_timestamp();
 if d.network_global_id<>-3 or d.state<>'awaiting_delivery' or d.cancellation_requested_at is not null or d.recipient_seen_at is not null
 or d.observation is distinct from 'seller_owner' or d.observed_at is null or d.observed_at<t-interval '2 minutes' or d.observed_at>t
 or v4_channel_admin_private.delivery_deadline(p_order) is null or v4_channel_admin_private.delivery_deadline(p_order)>t
 or exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=p_order)
 or not exists(select 1 from public.v4_offchain_orders x join public.v4_offchain_testnet_pilot p on p.order_id=x.id and p.chat_id=d.chat_id
 where x.id=p_order and x.state='pilot_locked' and x.chat_id=d.chat_id and p.network_global_id=-3
 and x.buyer_telegram_id=p.buyer_id and x.seller_telegram_id=p.seller_id and x.recipient_telegram_id=p.recipient_id
 and (
 exists(select 1 from public.v4_offchain_testnet_payment_intents i where i.order_id=x.id and i.vault=d.vault and i.network_global_id=-3 and i.state='funded' and i.evidence->>'evidenceHash'=d.payment_evidence_hash and i.evidence->>'vaultTransactionHash'=d.payment_tx_hash)
 or exists(select 1 from v4_channel_admin_private.v2_intents i join v4_channel_admin_private.v2_enrollment e using(order_id) where i.order_id=x.id and i.vault=d.vault and i.network_global_id=-3 and i.state='funded' and i.code_hash=e.code_hash and i.evidence->>'evidenceHash'=d.payment_evidence_hash and i.evidence->>'vaultTransactionHash'=d.payment_tx_hash)
 ))
 or exists(select 1 from v4_channel_admin_private.agreements a join v4_channel_admin_private.agreement_decisions k on k.agreement_id=a.id where a.order_id=p_order and a.kind='split' and k.accepted and a.expires_at>t)
 then return false;end if;
 update public.v4_offchain_delivery set state='cancel_review',cancellation_source='timeout',cancellation_requested_at=t,revision=gen_random_uuid(),observed_at=null where order_id=p_order;
 insert into public.v4_offchain_delivery_notices(order_id,kind) values(p_order,'cancel') on conflict do nothing;
 return true;
end $fn$;

commit;
