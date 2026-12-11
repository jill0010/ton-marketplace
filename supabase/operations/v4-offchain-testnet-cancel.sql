begin;
-- Private enrolled Testnet cancellation only. No payout/signing permission.
-- A confirmed recipient ownership observation is irreversible for refund
-- eligibility, even if a later Telegram query fails or ownership changes again.
alter table public.v4_offchain_delivery add column recipient_seen_at timestamptz;
update public.v4_offchain_delivery set recipient_seen_at=observed_at
 where state<>'settled' and observation='recipient_owner' and observed_at is not null;
create function public.v4_offchain_request_pilot_cancel(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=d.chat_id
 join public.v4_offchain_testnet_payment_intents i on i.order_id=o.id and i.vault=d.vault
 where d.order_id=p_order and d.network_global_id=-3 and p.network_global_id=-3 and i.network_global_id=-3
 and o.state='pilot_locked' and i.state='funded' and o.buyer_telegram_id=p_id and p.buyer_id=p_id
 and o.seller_telegram_id=p.seller_id and o.recipient_telegram_id=p.recipient_id
 and d.recipient_seen_at is null and d.state in ('awaiting_delivery','cancel_review')) then return false;end if;
 return public.v4_offchain_request_delivery_cancel(p_actor,p_session,p_id,p_verified_at,p_order);
end $$;
create function public.v4_offchain_claim_pilot_cancel_notice(p_order uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare n public.v4_offchain_delivery_notices%rowtype; payload jsonb;
begin
 select q.* into n from public.v4_offchain_delivery_notices q
 join public.v4_offchain_delivery d on d.order_id=q.order_id
 join public.v4_offchain_orders o on o.id=d.order_id
 join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=d.chat_id
 join public.v4_offchain_testnet_payment_intents i on i.order_id=o.id and i.vault=d.vault
 where q.order_id=p_order and q.kind='cancel' and q.sent_at is null and q.attempts<10
 and (q.lease_until is null or q.lease_until<clock_timestamp())
 and d.network_global_id=-3 and p.network_global_id=-3 and i.network_global_id=-3
 and o.state='pilot_locked' and i.state='funded'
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
create function public.v4_offchain_finish_pilot_cancel_notice(p_order uuid,p_kind text,p_lease uuid,p_sent boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_kind is distinct from 'cancel' or p_sent is null then return false;end if;
 perform 1 from public.v4_offchain_delivery d join public.v4_offchain_testnet_pilot p on p.order_id=d.order_id and p.chat_id=d.chat_id
 where d.order_id=p_order and d.network_global_id=-3 and p.network_global_id=-3 for update of d;
 if not found then return false;end if;
 update public.v4_offchain_delivery_notices set sent_at=case when p_sent then clock_timestamp() else null end,
 lease_id=null,lease_until=case when p_sent then null else clock_timestamp()+interval '5 minutes' end
 where order_id=p_order and kind='cancel' and lease_id=p_lease and sent_at is null;
 if not found then return false;end if;
 if p_sent then
  update public.v4_offchain_delivery set cancellation_notice_at=clock_timestamp(),revision=gen_random_uuid(),observed_at=null
  where order_id=p_order and state in ('cancel_review','disputed') and recipient_seen_at is null and cancellation_notice_at is null;
 end if;
 return true;
end $$;
create or replace function public.v4_offchain_delivery_observe(p_order uuid,p_revision uuid,p_result text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_result is null or p_result not in ('recipient_owner','seller_owner','other_owner','unknown') then return false;end if;
 update public.v4_offchain_delivery set state=case
  when p_result='recipient_owner' then 'delivery_review'
  when recipient_seen_at is not null then 'disputed'
  when p_result='seller_owner' and cancellation_requested_at>=funded_at+interval '24 hours' and cancellation_notice_at<=clock_timestamp()-interval '1 hour' then 'refund_review'
  when p_result='seller_owner' and cancellation_requested_at is not null then 'cancel_review'
  when p_result='seller_owner' and state in ('awaiting_delivery','disputed') and cancellation_requested_at is null then 'awaiting_delivery'
  else 'disputed' end,
 recipient_seen_at=case when p_result='recipient_owner' then coalesce(recipient_seen_at,clock_timestamp()) else recipient_seen_at end,
 observed_at=clock_timestamp(),observation=p_result,revision=gen_random_uuid()
 where order_id=p_order and revision=p_revision and state<>'settled';
 return found;
end $$;
revoke all on function public.v4_offchain_request_pilot_cancel(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_claim_pilot_cancel_notice(uuid),public.v4_offchain_finish_pilot_cancel_notice(uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.v4_offchain_request_pilot_cancel(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_claim_pilot_cancel_notice(uuid),public.v4_offchain_finish_pilot_cancel_notice(uuid,text,uuid,boolean) to service_role;
commit;
