begin;
-- Local operator-only ledger. The owner invokes the reviewed native verifier.
-- Neither service_role nor browser roles may create/accept payment evidence.
create table public.v4_offchain_testnet_payment_intents(
 order_id uuid primary key references public.v4_offchain_orders(id),
 network_global_id integer not null default -3 check(network_global_id=-3),
 vault text not null unique check(vault ~ '^0:[0-9a-f]{64}$'),
 code_hash text not null check(code_hash='bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e'),
 data_hash text not null check(data_hash ~ '^[0-9a-f]{64}$'),
 body_hash text not null check(body_hash ~ '^[0-9a-f]{64}$'),
 recipient_commitment text not null check(recipient_commitment ~ '^[0-9a-f]{64}$'),
 quote_created_at bigint not null,
 pay_until bigint not null check(pay_until>quote_created_at and pay_until<=quote_created_at+300),
 amount_nano bigint not null check(amount_nano between 200000001 and 1200000000),
 state text not null default 'prepared' check(state in ('prepared','funded')),
 evidence jsonb,
 check((state='funded')=(evidence is not null))
);
alter table public.v4_offchain_testnet_payment_intents enable row level security;
revoke all on public.v4_offchain_testnet_payment_intents from public,anon,authenticated,service_role;
-- Do not infer identity proof from an enrollment or a mainnet wallet.
-- This query is restricted to the database owner and rebinds the pilot row.
create function public.v4_offchain_testnet_payment_context(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',o.id,'state',o.state,'networkGlobalId',p.network_global_id,
 'chatId',o.chat_id,'buyerWallet',o.buyer_wallet,'sellerWallet',o.seller_wallet,
 'buyerTelegramId',o.buyer_telegram_id,'sellerTelegramId',o.seller_telegram_id,'recipientTelegramId',o.recipient_telegram_id,
 'priceNano',o.price_nano::text,'feeBps',o.fee_bps,'intent',to_jsonb(i))
 from public.v4_offchain_orders o join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=o.chat_id
 left join public.v4_offchain_testnet_payment_intents i on i.order_id=o.id
 where o.id=p_order and o.state='pilot_locked' and p.network_global_id=-3
 and o.buyer_telegram_id=p.buyer_id and o.seller_telegram_id=p.seller_id and o.recipient_telegram_id=p.recipient_id
 and o.recipient_username=p.recipient_username and o.buyer_wallet=p.buyer_wallet and o.seller_wallet=p.seller_wallet
 and o.price_nano=p.price_nano and o.reserve_nano=200000000 and o.fee_bps=0
$$;
create function public.v4_offchain_prepare_testnet_payment(p_order uuid,p_intent jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c jsonb; o public.v4_offchain_orders%rowtype; i public.v4_offchain_testnet_payment_intents%rowtype; t bigint:=floor(extract(epoch from clock_timestamp()));
begin
 select * into o from public.v4_offchain_orders where id=p_order for update;
 c:=public.v4_offchain_testnet_payment_context(p_order);
 if c is null or p_intent->>'orderId' is distinct from p_order::text or p_intent->>'networkGlobalId' is distinct from '-3' then raise exception 'Unbound pilot order';end if;
 select * into i from public.v4_offchain_testnet_payment_intents where order_id=p_order;
 if found then
  if i.vault is distinct from p_intent->>'vault' or i.data_hash is distinct from p_intent->>'dataHash' or i.body_hash is distinct from p_intent->>'bodyHash' or i.recipient_commitment is distinct from p_intent->>'recipientCommitment' or i.quote_created_at is distinct from (p_intent->>'quoteCreatedAt')::bigint or i.pay_until is distinct from (p_intent->>'payUntil')::bigint then raise exception 'Immutable payment intent';end if;
  return true;
 end if;
 if (p_intent->>'quoteCreatedAt')::bigint not between t-30 and t+30 or (p_intent->>'payUntil')::bigint<=t+120 or p_intent->>'amountNano' is distinct from (o.price_nano+o.reserve_nano)::text then raise exception 'Invalid payment window or amount';end if;
 insert into public.v4_offchain_testnet_payment_intents(order_id,vault,code_hash,data_hash,body_hash,recipient_commitment,quote_created_at,pay_until,amount_nano)
 values(p_order,p_intent->>'vault',p_intent->>'codeHash',p_intent->>'dataHash',p_intent->>'bodyHash',p_intent->>'recipientCommitment',(p_intent->>'quoteCreatedAt')::bigint,(p_intent->>'payUntil')::bigint,(p_intent->>'amountNano')::bigint);
 return true;
end $$;
create function public.v4_offchain_admit_testnet_payment(p_order uuid,p_evidence jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare o public.v4_offchain_orders%rowtype; i public.v4_offchain_testnet_payment_intents%rowtype; c jsonb; funded bigint;
begin
 -- Serialize with the existing channel enrollment and delivery guard.
 perform 1 from public.v4_offchain_channels where chat_id=(select chat_id from public.v4_offchain_orders where id=p_order) for update;
 select * into o from public.v4_offchain_orders where id=p_order for update;
 c:=public.v4_offchain_testnet_payment_context(p_order);
 select * into i from public.v4_offchain_testnet_payment_intents where order_id=p_order for update;
 if c is null or not found then raise exception 'Missing locked pilot intent';end if;
 if i.state='funded' then
  if i.evidence is distinct from p_evidence then raise exception 'Conflicting payment evidence';end if;
  return true;
 end if;
 if p_evidence->>'orderId' is distinct from p_order::text or p_evidence->>'networkGlobalId' is distinct from '-3' or p_evidence->>'vault' is distinct from i.vault or p_evidence->>'amountNano' is distinct from i.amount_nano::text or p_evidence->>'paymentAuthenticated' is distinct from 'true' or p_evidence->>'unchangedFundedState' is distinct from 'true' or p_evidence->>'syntheticFixtureOnly' is distinct from 'false' then raise exception 'Evidence identity mismatch';end if;
 funded:=(p_evidence->>'fundedAt')::bigint;
 if funded is null or funded not between i.quote_created_at and i.pay_until then raise exception 'Funding outside intent';end if;
 if not exists(select 1 from public.v4_offchain_channels c where c.chat_id=o.chat_id and c.seller_telegram_id=o.seller_telegram_id and c.username=o.username and c.state in ('draft','delisted','suspended')) then raise exception 'Channel identity mismatch';end if;
 insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at)
 values(p_order,o.chat_id,-3,i.vault,p_evidence->>'vaultTransactionHash',p_evidence->>'evidenceHash',to_timestamp(funded));
 update public.v4_offchain_channels set state='suspended',reason='testnet_delivery_locked',revision=gen_random_uuid(),updated_at=clock_timestamp() where chat_id=o.chat_id;
 insert into public.v4_offchain_delivery_notices(order_id,kind) values(p_order,'delivery');
 update public.v4_offchain_testnet_payment_intents set state='funded',evidence=p_evidence where order_id=p_order;
 return true;
end $$;
revoke all on function public.v4_offchain_testnet_payment_context(uuid),public.v4_offchain_prepare_testnet_payment(uuid,jsonb),public.v4_offchain_admit_testnet_payment(uuid,jsonb) from public,anon,authenticated,service_role;
commit;
