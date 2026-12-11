begin;
-- Refund pilot is zero-cost only; no mainnet or general release.
create table public.v4_offchain_testnet_refunds(
 order_id uuid primary key references public.v4_offchain_delivery(order_id),
 network_global_id integer not null check(network_global_id=-3),
 vault text not null unique check(vault ~ '^0:[0-9a-f]{64}$'),
 statement_hash text not null unique check(statement_hash ~ '^[0-9a-f]{64}$'),
 dispatch_tx_hash text not null unique check(dispatch_tx_hash ~ '^[0-9a-f]{64}$'),
 buyer_tx_hash text not null unique check(buyer_tx_hash ~ '^[0-9a-f]{64}$'),
 evidence_hash text not null unique check(evidence_hash ~ '^[0-9a-f]{64}$'),
 evidence jsonb not null,refunded_at timestamptz not null default clock_timestamp()
);
alter table public.v4_offchain_testnet_refunds enable row level security;
revoke all on public.v4_offchain_testnet_refunds from public,anon,authenticated,service_role;
alter table public.v4_offchain_delivery drop constraint v4_offchain_delivery_state_check;
alter table public.v4_offchain_delivery add constraint v4_offchain_delivery_state_check check(state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed','settled','refunded'));
alter table public.v4_offchain_orders drop constraint v4_offchain_orders_state_check;
alter table public.v4_offchain_orders add constraint v4_offchain_orders_state_check check(state in ('reserved','cancelled','expired','invalidated','pilot_locked','settled','refunded'));
create or replace function public.v4_offchain_guard_settled_delivery()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.state in ('settled','refunded') then
  if new is distinct from old then raise exception 'Terminal delivery immutable';end if;
 elsif old.recipient_seen_at is not null and new.recipient_seen_at is distinct from old.recipient_seen_at then
  raise exception 'Recipient observation cannot be erased';
 elsif new.state='settled' then
  if not exists(select 1 from public.v4_offchain_testnet_settlements s where s.order_id=new.order_id and s.vault=new.vault) then raise exception 'Settlement receipt required';end if;
 elsif new.state='refunded' then
  if not exists(select 1 from public.v4_offchain_testnet_refunds r where r.order_id=new.order_id and r.vault=new.vault) then raise exception 'Refund receipt required';end if;
 end if;
 return new;
end $$;
create function public.v4_offchain_close_testnet_refund(p_order uuid,p_evidence jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.v4_offchain_delivery%rowtype; o public.v4_offchain_orders%rowtype; i public.v4_offchain_testnet_payment_intents%rowtype; old_e jsonb; b jsonb; c jsonb; sent timestamptz; dispatch_at timestamptz; observed timestamptz;
begin
 perform 1 from public.v4_offchain_channels where chat_id=(select chat_id from public.v4_offchain_orders where id=p_order) for update;
 select * into o from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Unknown order';end if;
 select * into d from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then raise exception 'Unknown delivery';end if;
 select evidence into old_e from public.v4_offchain_testnet_refunds where order_id=p_order;
 if found then
  if old_e is distinct from p_evidence or d.state<>'refunded' or o.state<>'refunded' then raise exception 'Conflicting refund evidence';end if;
  return true;
 end if;
 select * into i from public.v4_offchain_testnet_payment_intents where order_id=p_order for update;
 if not found or i.state<>'funded' or i.vault<>d.vault or i.network_global_id<>-3
 or i.evidence->>'evidenceHash' is distinct from d.payment_evidence_hash or i.evidence->>'vaultTransactionHash' is distinct from d.payment_tx_hash
 or o.state<>'pilot_locked' or d.network_global_id<>-3 or d.state<>'refund_review' or d.observation is distinct from 'seller_owner' or d.recipient_seen_at is not null
 or o.fee_bps<>0 or i.amount_nano<>o.price_nano+o.reserve_nano
 or d.cancellation_requested_at is null or d.cancellation_requested_at<d.funded_at+interval '24 hours'
 or d.cancellation_notice_at is null or d.cancellation_notice_at<d.cancellation_requested_at
 or not exists(select 1 from public.v4_offchain_testnet_pilot p where p.order_id=p_order and p.chat_id=d.chat_id and p.network_global_id=-3 and p.buyer_id=o.buyer_telegram_id and p.seller_id=o.seller_telegram_id and p.recipient_id=o.recipient_telegram_id)
 or exists(select 1 from public.v4_offchain_testnet_settlements s where s.order_id=p_order) then raise exception 'Refund not eligible';end if;
 select n.sent_at into sent from public.v4_offchain_delivery_notices n where n.order_id=p_order and n.kind='cancel' for update;
 if sent is null or sent<d.cancellation_requested_at or sent>d.cancellation_notice_at then raise exception 'No verified notice';end if;
 if p_evidence->>'orderId' is distinct from p_order::text or p_evidence->>'networkGlobalId' is distinct from '-3' or p_evidence->>'outcome' is distinct from '2'
 or p_evidence->>'vault' is distinct from d.vault or p_evidence->>'dispatchAuthenticated' is distinct from 'true' or p_evidence->>'recipientReceiptsVerified' is distinct from 'true'
 or p_evidence->>'syntheticFixtureOnly' is distinct from 'false' or p_evidence->>'mayBroadcast' is distinct from 'false' or jsonb_typeof(p_evidence->'receipts') is distinct from 'array'
 or coalesce(p_evidence->>'decisionEvidenceHash','') !~ '^[0-9a-f]{64}$' then raise exception 'Invalid native refund evidence';end if;
 c:=p_evidence->'cancellationEvidence';
 dispatch_at:=to_timestamp((p_evidence->>'dispatchAt')::bigint);
 observed:=(c->>'observedAt')::timestamptz;
 if c->>'orderId' is distinct from p_order::text or c->>'networkGlobalId' is distinct from '-3' or c->>'vault' is distinct from d.vault
 or c->>'paymentEvidenceHash' is distinct from d.payment_evidence_hash or c->>'paymentTransactionHash' is distinct from d.payment_tx_hash
 or c->>'chatId' is distinct from d.chat_id or c->>'recipientId' is distinct from o.recipient_telegram_id
 or c->>'observation' is distinct from 'seller_owner' or c->'recipientSeenAt' is distinct from 'null'::jsonb
 or (c->>'fundedAt')::timestamptz is distinct from d.funded_at
 or (c->>'cancellationRequestedAt')::timestamptz is distinct from d.cancellation_requested_at
 or (c->>'cancellationNoticeAt')::timestamptz is distinct from d.cancellation_notice_at
 or (c->>'cancelNoticeSentAt')::timestamptz is distinct from sent
 or dispatch_at is null or observed is null or observed<d.cancellation_notice_at+interval '1 hour'
 or dispatch_at<d.funded_at+interval '25 hours' or dispatch_at<observed or dispatch_at>clock_timestamp()+interval '5 seconds'
 then raise exception 'Refund decision timing mismatch';end if;
 if jsonb_array_length(p_evidence->'receipts')<>1 then raise exception 'Expected one refund receipt';end if;
 b:=p_evidence->'receipts'->0;
 if b->>'kind' is distinct from '4' or b->>'destination' is distinct from o.buyer_wallet
 or b->>'amountNano' is distinct from i.amount_nano::text or b->>'creditedNano' is distinct from i.amount_nano::text
 or coalesce(b->>'transactionHash','') !~ '^[0-9a-f]{64}$' or b->>'transactionHash'=p_evidence->>'dispatchTransactionHash'
 or coalesce(b->>'messageHash','') !~ '^[0-9a-f]{64}$' then raise exception 'Refund receipt mismatch';end if;
 insert into public.v4_offchain_testnet_refunds(order_id,network_global_id,vault,statement_hash,dispatch_tx_hash,buyer_tx_hash,evidence_hash,evidence)
 values(p_order,-3,d.vault,p_evidence->>'statementHash',p_evidence->>'dispatchTransactionHash',b->>'transactionHash',p_evidence->>'evidenceHash',p_evidence);
 update public.v4_offchain_orders set state='refunded' where id=p_order;
 update public.v4_offchain_delivery set state='refunded',revision=gen_random_uuid() where order_id=p_order;
 return true;
end $$;
revoke all on function public.v4_offchain_close_testnet_refund(uuid,jsonb) from public,anon,authenticated,service_role;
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
 where order_id=p_order and revision=p_revision and state not in ('settled','refunded');
 return found;
end $$;
commit;
