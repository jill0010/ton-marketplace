begin;
-- Owner-only reconciliation from the trusted native VPS verifier. The
-- database validates identity/amounts, not cryptographic TON block proofs.
create table public.v4_offchain_testnet_settlements(
 order_id uuid primary key references public.v4_offchain_delivery(order_id),
 network_global_id integer not null check(network_global_id=-3),
 vault text not null unique check(vault ~ '^0:[0-9a-f]{64}$'),
 statement_hash text not null unique check(statement_hash ~ '^[0-9a-f]{64}$'),
 dispatch_tx_hash text not null unique check(dispatch_tx_hash ~ '^[0-9a-f]{64}$'),
 seller_tx_hash text not null unique check(seller_tx_hash ~ '^[0-9a-f]{64}$'),
 buyer_tx_hash text not null unique check(buyer_tx_hash ~ '^[0-9a-f]{64}$'),
 evidence_hash text not null unique check(evidence_hash ~ '^[0-9a-f]{64}$'),
 evidence jsonb not null,
 settled_at timestamptz not null default clock_timestamp()
);
alter table public.v4_offchain_testnet_settlements enable row level security;
revoke all on public.v4_offchain_testnet_settlements from public,anon,authenticated,service_role;
alter table public.v4_offchain_delivery drop constraint v4_offchain_delivery_state_check;
alter table public.v4_offchain_delivery add constraint v4_offchain_delivery_state_check
 check(state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed','settled'));
alter table public.v4_offchain_orders drop constraint v4_offchain_orders_state_check;
alter table public.v4_offchain_orders add constraint v4_offchain_orders_state_check
 check(state in ('reserved','cancelled','expired','invalidated','pilot_locked','settled'));
-- Old observer revisions and even a direct service-role UPDATE cannot reopen
-- a settled delivery or manufacture a settled delivery without the ledger.
create function public.v4_offchain_guard_settled_delivery()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.state='settled' then
  if new is distinct from old then raise exception 'Settled delivery immutable';end if;
 elsif new.state='settled' then
  if not exists(select 1 from public.v4_offchain_testnet_settlements s where s.order_id=new.order_id and s.vault=new.vault) then
   raise exception 'Settlement receipt required';
  end if;
 end if;
 return new;
end $$;
create trigger v4_offchain_guard_settled_delivery before update on public.v4_offchain_delivery
for each row execute function public.v4_offchain_guard_settled_delivery();
revoke all on function public.v4_offchain_guard_settled_delivery() from public,anon,authenticated,service_role;
create function public.v4_offchain_close_testnet_delivery(p_order uuid,p_evidence jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.v4_offchain_delivery%rowtype; o public.v4_offchain_orders%rowtype; i public.v4_offchain_testnet_payment_intents%rowtype; old_e jsonb; s jsonb; b jsonb;
begin
 -- Serialize closure with the existing channel/order/admission locks.
 perform 1 from public.v4_offchain_channels where chat_id=(select chat_id from public.v4_offchain_orders where id=p_order) for update;
 select * into o from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Unknown order';end if;
 select * into d from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then raise exception 'Unknown delivery';end if;
 select evidence into old_e from public.v4_offchain_testnet_settlements where order_id=p_order;
 if found then
  if old_e is distinct from p_evidence or d.state<>'settled' or o.state<>'settled' then raise exception 'Conflicting settlement evidence';end if;
  return true;
 end if;
 select * into i from public.v4_offchain_testnet_payment_intents where order_id=p_order for update;
 if not found or i.state<>'funded' or i.vault<>d.vault or i.network_global_id<>-3 or i.evidence->>'evidenceHash' is distinct from d.payment_evidence_hash or i.evidence->>'vaultTransactionHash' is distinct from d.payment_tx_hash
 or o.state<>'pilot_locked' or d.network_global_id<>-3 or d.state<>'delivery_review' or d.observation is distinct from 'recipient_owner'
 or o.fee_bps<>0 or i.amount_nano<>o.price_nano+o.reserve_nano then raise exception 'Delivery not eligible for verified success closure';end if;
 if p_evidence->>'orderId' is distinct from p_order::text or p_evidence->>'networkGlobalId' is distinct from '-3' or p_evidence->>'vault' is distinct from d.vault
 or p_evidence->>'dispatchAuthenticated' is distinct from 'true' or p_evidence->>'recipientReceiptsVerified' is distinct from 'true'
 or p_evidence->>'syntheticFixtureOnly' is distinct from 'false' or p_evidence->>'mayBroadcast' is distinct from 'false'
 or jsonb_typeof(p_evidence->'receipts') is distinct from 'array' then raise exception 'Invalid native receipt evidence';end if;
 if jsonb_array_length(p_evidence->'receipts')<>2 then raise exception 'Expected exactly two receipts';end if;
 select x into s from jsonb_array_elements(p_evidence->'receipts') x where x->>'kind'='1';
 select x into b from jsonb_array_elements(p_evidence->'receipts') x where x->>'kind'='3';
 if s->>'destination' is distinct from o.seller_wallet or b->>'destination' is distinct from o.buyer_wallet
 or s->>'amountNano' is distinct from o.price_nano::text or s->>'creditedNano' is distinct from o.price_nano::text
 or b->>'amountNano' is distinct from o.reserve_nano::text or b->>'creditedNano' is distinct from o.reserve_nano::text
 or s->>'transactionHash' is null or b->>'transactionHash' is null or s->>'transactionHash'=b->>'transactionHash'
 or s->>'transactionHash'=p_evidence->>'dispatchTransactionHash' or b->>'transactionHash'=p_evidence->>'dispatchTransactionHash'
 or s->>'messageHash' is null or b->>'messageHash' is null or s->>'messageHash'=b->>'messageHash' then raise exception 'Payout receipt mismatch';end if;
 insert into public.v4_offchain_testnet_settlements(order_id,network_global_id,vault,statement_hash,dispatch_tx_hash,seller_tx_hash,buyer_tx_hash,evidence_hash,evidence)
 values(p_order,-3,d.vault,p_evidence->>'statementHash',p_evidence->>'dispatchTransactionHash',s->>'transactionHash',b->>'transactionHash',p_evidence->>'evidenceHash',p_evidence);
 update public.v4_offchain_orders set state='settled' where id=p_order;
 update public.v4_offchain_delivery set state='settled',revision=gen_random_uuid() where order_id=p_order;
 -- Retain the channel enrollment, suspension and all original payment locks.
 return true;
end $$;
revoke all on function public.v4_offchain_close_testnet_delivery(uuid,jsonb) from public,anon,authenticated,service_role;
-- Do not let an in-flight old observation write to a terminal row.
create or replace function public.v4_offchain_delivery_observe(p_order uuid,p_revision uuid,p_result text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_result is null or p_result not in ('recipient_owner','seller_owner','other_owner','unknown') then return false;end if;
 update public.v4_offchain_delivery set
 state=case
  when p_result='recipient_owner' then 'delivery_review'
  when p_result='seller_owner' and state in ('cancel_review','refund_review') and cancellation_notice_at<=clock_timestamp()-interval '1 hour' then 'refund_review'
  when p_result='seller_owner' and state in ('awaiting_delivery','cancel_review') then state
  else 'disputed' end,
 observed_at=clock_timestamp(),observation=p_result,revision=gen_random_uuid()
 where order_id=p_order and revision=p_revision and state<>'settled';
 return found;
end $$;
commit;
