begin;
-- Independent V2 owner-only ledger; no implicit conversion of legacy orders.
create table if not exists v4_channel_admin_private.v2_enrollment(
 order_id uuid primary key references public.v4_offchain_orders(id),
 code_hash text not null check(code_hash ~ '^[a-f0-9]{64}$' and code_hash<>'bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e' and code_hash<>repeat('0',64)),
 enrolled_at timestamptz not null default clock_timestamp()
);
create table if not exists v4_channel_admin_private.v2_intents(
 order_id uuid primary key references v4_channel_admin_private.v2_enrollment(order_id),
 network_global_id integer not null default -3 check(network_global_id=-3),
 vault text not null unique check(vault ~ '^0:[a-f0-9]{64}$'),
 code_hash text not null check(code_hash ~ '^[a-f0-9]{64}$'),
 data_hash text not null check(data_hash ~ '^[a-f0-9]{64}$'),
 body_hash text not null check(body_hash ~ '^[a-f0-9]{64}$'),
 recipient_commitment text not null check(recipient_commitment ~ '^[a-f0-9]{64}$'),
 quote_created_at bigint not null,
 pay_until bigint not null check(pay_until>quote_created_at and pay_until<=quote_created_at+300),
 amount_nano bigint not null check(amount_nano between 200000001 and 1200000000),
 state text not null default 'prepared' check(state in ('prepared','funded')),
 evidence jsonb,check((state='funded')=(evidence is not null))
);
alter table v4_channel_admin_private.v2_enrollment enable row level security;
alter table v4_channel_admin_private.v2_intents enable row level security;
revoke all on v4_channel_admin_private.v2_enrollment,v4_channel_admin_private.v2_intents from public,anon,authenticated,service_role;
create or replace function public.v4_channel_v2_enroll(p_order uuid,p_code text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare old text;
begin
 if p_order is null or p_order in ('06058983-0d06-4c8a-ae44-3544d24748fd'::uuid,'3910f03d-511c-48f5-bfb4-ba430ab3c760'::uuid) or p_code is null or p_code !~ '^[a-f0-9]{64}$' or p_code in ('bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e',repeat('0',64)) then raise exception 'Invalid V2 enrollment';end if;
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Unknown order';end if;
 select code_hash into old from v4_channel_admin_private.v2_enrollment where order_id=p_order;
 if found then
  if old is distinct from p_code then raise exception 'Immutable V2 enrollment';end if;return true;
 end if;
 if public.v4_offchain_testnet_payment_context(p_order) is null or exists(select 1 from public.v4_offchain_testnet_payment_intents where order_id=p_order) or exists(select 1 from public.v4_offchain_delivery where order_id=p_order) then raise exception 'New unpaid pilot required';end if;
 insert into v4_channel_admin_private.v2_enrollment(order_id,code_hash) values(p_order,p_code);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.guard_v1_intent()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 perform 1 from public.v4_offchain_orders where id=new.order_id for update;
 if exists(select 1 from v4_channel_admin_private.v2_enrollment where order_id=new.order_id) then raise exception 'Order enrolled for V2 only';end if;
 return new;
end $fn$;
create trigger v4_channel_guard_v1_intent before insert on public.v4_offchain_testnet_payment_intents for each row execute function v4_channel_admin_private.guard_v1_intent();
create or replace function public.v4_channel_v2_payment_context(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select c.context||jsonb_build_object('escrowVersion',2,'reviewedCodeHash',e.code_hash,'intent',to_jsonb(i))
 from v4_channel_admin_private.v2_enrollment e
 left join v4_channel_admin_private.v2_intents i on i.order_id=e.order_id
 cross join lateral (select public.v4_offchain_testnet_payment_context(e.order_id) as context)c
 where e.order_id=p_order and c.context is not null and not exists(select 1 from public.v4_offchain_testnet_payment_intents where order_id=p_order)
$fn$;
create function public.v4_channel_v2_prepare_payment(p_order uuid,p_intent jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c jsonb; o public.v4_offchain_orders%rowtype; i v4_channel_admin_private.v2_intents%rowtype; t bigint:=floor(extract(epoch from clock_timestamp()));
begin
 select * into o from public.v4_offchain_orders where id=p_order for update;
 c:=public.v4_channel_v2_payment_context(p_order);
 if c is null or p_intent->>'orderId' is distinct from p_order::text or p_intent->>'networkGlobalId' is distinct from '-3' or p_intent->>'escrowVersion' is distinct from '2' or p_intent->>'codeHash' is distinct from c->>'reviewedCodeHash' then raise exception 'Unbound pilot order';end if;
 select * into i from v4_channel_admin_private.v2_intents where order_id=p_order;
 if found then
  if i.code_hash is distinct from p_intent->>'codeHash' or i.amount_nano::text is distinct from p_intent->>'amountNano' or i.vault is distinct from p_intent->>'vault' or i.data_hash is distinct from p_intent->>'dataHash' or i.body_hash is distinct from p_intent->>'bodyHash' or i.recipient_commitment is distinct from p_intent->>'recipientCommitment' or i.quote_created_at is distinct from (p_intent->>'quoteCreatedAt')::bigint or i.pay_until is distinct from (p_intent->>'payUntil')::bigint then raise exception 'Immutable payment intent';end if;
  return true;
 end if;
 if p_intent->>'quoteCreatedAt' is null or p_intent->>'payUntil' is null or (p_intent->>'quoteCreatedAt')::bigint not between t-30 and t+30 or (p_intent->>'payUntil')::bigint<=t+120 or p_intent->>'amountNano' is distinct from (o.price_nano+o.reserve_nano)::text then raise exception 'Invalid payment window or amount';end if;
 if exists(select 1 from public.v4_offchain_delivery where order_id=p_order or vault=p_intent->>'vault') or exists(select 1 from public.v4_offchain_testnet_payment_intents where vault=p_intent->>'vault') then raise exception 'Vault already bound';end if;
 insert into v4_channel_admin_private.v2_intents(order_id,vault,code_hash,data_hash,body_hash,recipient_commitment,quote_created_at,pay_until,amount_nano)
 values(p_order,p_intent->>'vault',p_intent->>'codeHash',p_intent->>'dataHash',p_intent->>'bodyHash',p_intent->>'recipientCommitment',(p_intent->>'quoteCreatedAt')::bigint,(p_intent->>'payUntil')::bigint,(p_intent->>'amountNano')::bigint);
 return true;
end $$;
create function public.v4_channel_v2_admit_payment(p_order uuid,p_evidence jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare o public.v4_offchain_orders%rowtype; i v4_channel_admin_private.v2_intents%rowtype; c jsonb; funded bigint;
begin
 -- Serialize with the existing channel enrollment and delivery guard.
 perform 1 from public.v4_offchain_channels where chat_id=(select chat_id from public.v4_offchain_orders where id=p_order) for update;
 select * into o from public.v4_offchain_orders where id=p_order for update;
 c:=public.v4_channel_v2_payment_context(p_order);
 select * into i from v4_channel_admin_private.v2_intents where order_id=p_order for update;
 if c is null or not found then raise exception 'Missing locked pilot intent';end if;
 if i.state='funded' then
  if i.evidence is distinct from p_evidence then raise exception 'Conflicting payment evidence';end if;
  return true;
 end if;
 if p_evidence->>'orderId' is distinct from p_order::text or p_evidence->>'networkGlobalId' is distinct from '-3' or p_evidence->>'escrowVersion' is distinct from '2' or p_evidence->>'codeHash' is distinct from i.code_hash or p_evidence->>'dataHash' is distinct from i.data_hash or p_evidence->>'bodyHash' is distinct from i.body_hash or p_evidence->>'mayBroadcast' is distinct from 'false' or p_evidence->>'vault' is distinct from i.vault or p_evidence->>'amountNano' is distinct from i.amount_nano::text or p_evidence->>'paymentAuthenticated' is distinct from 'true' or p_evidence->>'unchangedFundedState' is distinct from 'true' or p_evidence->>'syntheticFixtureOnly' is distinct from 'false' then raise exception 'Evidence identity mismatch';end if;
 if exists(select 1 from public.v4_offchain_testnet_payment_intents where order_id=p_order or vault=i.vault) then raise exception 'Legacy intent collision';end if;
 funded:=(p_evidence->>'fundedAt')::bigint;
 if funded is null or funded not between i.quote_created_at and i.pay_until then raise exception 'Funding outside intent';end if;
 if not exists(select 1 from public.v4_offchain_channels c where c.chat_id=o.chat_id and c.seller_telegram_id=o.seller_telegram_id and c.username=o.username and c.state in ('draft','delisted','suspended')) then raise exception 'Channel identity mismatch';end if;
 insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at)
 values(p_order,o.chat_id,-3,i.vault,p_evidence->>'vaultTransactionHash',p_evidence->>'evidenceHash',to_timestamp(funded));
 update public.v4_offchain_channels set state='suspended',reason='testnet_delivery_locked',revision=gen_random_uuid(),updated_at=clock_timestamp() where chat_id=o.chat_id;
 insert into public.v4_offchain_delivery_notices(order_id,kind) values(p_order,'delivery');
 update v4_channel_admin_private.v2_intents set state='funded',evidence=p_evidence where order_id=p_order;
 return true;
end $$;

-- V1 executor must fail closed for V2 even if a caller requests normal
-- settlement/refund. Only a separately integrated V2 worker may act.
create or replace function v4_channel_admin_private.execution_clear(p_order uuid,p_outcome text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce(p_outcome in ('refund','settlement'),false)
 and not exists(select 1 from v4_channel_admin_private.v2_enrollment where order_id=p_order)
 and exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 where d.order_id=p_order and d.network_global_id=-3 and o.state='pilot_locked'
 and ((p_outcome='refund' and d.state='refund_review' and d.observation='seller_owner' and d.recipient_seen_at is null)
 or (p_outcome='settlement' and d.state='delivery_review' and d.observation='recipient_owner')))
 and not exists(select 1 from v4_channel_admin_private.execution_holds h where h.scope in (p_outcome,'order:'||p_order::text))
 and not exists(select 1 from v4_channel_admin_private.dispatch_admissions a where a.order_id=p_order)
 and (not exists(select 1 from v4_channel_admin_private.arbitration a where a.order_id=p_order)
 or (exists(select 1 from v4_channel_admin_private.arbitration a where a.order_id=p_order and a.outcome=p_outcome and a.expires_at>now())
 and not exists(select 1 from v4_channel_admin_private.execution_holds where scope='admin_money')))
$fn$;

create or replace function v4_channel_admin_private.v2_review_eligible(p_order uuid)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from v4_channel_admin_private.v2_intents i join v4_channel_admin_private.v2_enrollment e using(order_id)
 join public.v4_offchain_delivery d using(order_id) join public.v4_offchain_orders o on o.id=d.order_id
 where i.order_id=p_order and i.state='funded' and i.code_hash=e.code_hash and i.vault=d.vault
 and i.evidence->>'evidenceHash'=d.payment_evidence_hash and i.evidence->>'vaultTransactionHash'=d.payment_tx_hash
 and d.network_global_id=-3 and o.state='pilot_locked' and o.fee_bps=0 and d.state in ('awaiting_delivery','disputed')
 and d.funded_at<=now()-interval '25 hours' and d.cancellation_requested_at is null)
 and not exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=p_order)
 and not exists(select 1 from v4_channel_admin_private.execution_holds where scope in ('admin_money','settlement','refund','order:'||p_order::text))
 and not exists(select 1 from v4_channel_admin_private.agreements a join v4_channel_admin_private.agreement_decisions d on d.agreement_id=a.id where a.order_id=p_order and a.kind='split' and d.accepted and a.expires_at>now())
$fn$;
create or replace function v4_channel_admin_private.decide_agreement(p_order uuid,p_agreement uuid,p_accept boolean,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=v4_channel_admin_private.require_aal2(); a v4_channel_admin_private.agreements%rowtype; old v4_channel_admin_private.agreement_decisions%rowtype; deadline timestamptz;
begin
 if p_order is null or p_agreement is null or p_accept is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid decision';end if;
 -- Follow the order -> execution lock order used by participants.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 perform 1 from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into a from v4_channel_admin_private.agreements where id=p_agreement and order_id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 select * into old from v4_channel_admin_private.agreement_decisions where agreement_id=a.id;
 if found then
  if row(old.request_id,old.actor,old.accepted,old.reason) is distinct from row(p_request,actor,p_accept,btrim(p_reason)) then raise exception 'Already decided';end if;return true;
 end if;
 if p_accept then
  if a.expires_at<=clock_timestamp() or not v4_channel_admin_private.agreement_open(a.order_id,a.kind) or (select count(*) from v4_channel_admin_private.agreement_votes where agreement_id=a.id and accepted)<>2 then raise exception 'Both active consents required';end if;
  if a.kind='split' then
   if not exists(select 1 from v4_channel_admin_private.v2_enrollment where order_id=a.order_id) then raise exception 'Legacy escrow does not support split payout';end if;
   if not v4_channel_admin_private.v2_review_eligible(a.order_id) then raise exception 'V2 split review unavailable';end if;
   if a.buyer_principal is null or a.seller_principal is null or a.buyer_principal+a.seller_principal<>(select price_nano from public.v4_offchain_orders where id=a.order_id) then raise exception 'Invalid principal';end if;
  else deadline:=v4_channel_admin_private.delivery_deadline(a.order_id)+make_interval(days=>a.extension_days);end if;
 end if;
 insert into v4_channel_admin_private.agreement_decisions(agreement_id,request_id,actor,accepted,reason,new_deadline) values(a.id,p_request,actor,p_accept,btrim(p_reason),deadline);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.admin_agreements(p_order uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin perform v4_channel_admin_private.require_admin();return v4_channel_admin_private.agreement_rows(p_order)||jsonb_build_object('v2_review_eligible',v4_channel_admin_private.v2_review_eligible(p_order));end $fn$;

-- Trusted owner read only. No statement admission or signing permission.
create or replace function public.v4_channel_v2_approved_split(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('orderId',o.id,'vault',i.vault,'codeHash',i.code_hash,'buyerWallet',o.buyer_wallet,'sellerWallet',o.seller_wallet,
 'kind','split','agreementId',a.id,'buyerVoteId',b.request_id,'sellerVoteId',s.request_id,'adminDecisionId',k.request_id,
 'buyerAccepted',b.accepted,'sellerAccepted',s.accepted,'adminAccepted',k.accepted,
 'buyerPrincipalNano',a.buyer_principal::text,'sellerPrincipalNano',a.seller_principal::text,
 'createdAt',floor(extract(epoch from a.created_at))::bigint,'buyerVotedAt',floor(extract(epoch from b.created_at))::bigint,
 'sellerVotedAt',floor(extract(epoch from s.created_at))::bigint,'approvedAt',floor(extract(epoch from k.created_at))::bigint,
 'expiresAt',floor(extract(epoch from a.expires_at))::bigint)
 from v4_channel_admin_private.agreements a join v4_channel_admin_private.agreement_decisions k on k.agreement_id=a.id
 join v4_channel_admin_private.agreement_votes b on b.agreement_id=a.id and b.side='buyer'
 join v4_channel_admin_private.agreement_votes s on s.agreement_id=a.id and s.side='seller'
 join v4_channel_admin_private.v2_intents i on i.order_id=a.order_id join public.v4_offchain_orders o on o.id=a.order_id
 join public.v4_offchain_delivery d on d.order_id=o.id
 where a.order_id=p_order and a.kind='split' and b.accepted and s.accepted and k.accepted and a.expires_at>now()
 and i.state='funded' and d.vault=i.vault and d.payment_evidence_hash=i.evidence->>'evidenceHash' and d.payment_tx_hash=i.evidence->>'vaultTransactionHash'
 and o.state='pilot_locked' and o.fee_bps=0 and d.state in ('awaiting_delivery','disputed') and d.cancellation_requested_at is null
 and a.buyer_principal+a.seller_principal=o.price_nano
 and not exists(select 1 from v4_channel_admin_private.execution_holds where scope in ('admin_money','settlement','refund','order:'||p_order::text))
 and not exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=p_order)
$fn$;
revoke all on function public.v4_channel_v2_enroll(uuid,text),public.v4_channel_v2_payment_context(uuid),public.v4_channel_v2_prepare_payment(uuid,jsonb),public.v4_channel_v2_admit_payment(uuid,jsonb),public.v4_channel_v2_approved_split(uuid),v4_channel_admin_private.guard_v1_intent(),v4_channel_admin_private.v2_review_eligible(uuid) from public,anon,authenticated,service_role;
commit;
