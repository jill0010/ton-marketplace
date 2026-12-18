begin;
-- A distinct terminal record preserves the meaning of split (not a successful
-- channel handover). All new financial functions are owner-only invokers.
alter table v4_channel_admin_private.dispatch_admissions drop constraint dispatch_admissions_outcome_check;
alter table v4_channel_admin_private.dispatch_admissions add constraint dispatch_admissions_outcome_check check(outcome in ('settlement','refund','split'));
create table v4_channel_admin_private.v2_dispatch(
 order_id uuid primary key references v4_channel_admin_private.dispatch_admissions(order_id),
 outcome integer not null check(outcome in (1,2,3)),
 statement_hash text not null unique check(statement_hash ~ '^[a-f0-9]{64}$'),
 decision_evidence_hash text not null check(decision_evidence_hash ~ '^[a-f0-9]{64}$'),
 agreement_hash text not null check(agreement_hash ~ '^[a-f0-9]{64}$'),
 issued_at bigint not null, expires_at bigint not null check(expires_at>issued_at and expires_at<=issued_at+900),
 context jsonb not null
);
create table v4_channel_admin_private.v2_receipts(
 order_id uuid primary key references v4_channel_admin_private.v2_dispatch(order_id),
 vault text not null unique, outcome integer not null check(outcome in (1,2,3)),
 dispatch_tx_hash text not null unique check(dispatch_tx_hash ~ '^[a-f0-9]{64}$'),
 evidence_hash text not null unique check(evidence_hash ~ '^[a-f0-9]{64}$'),
 evidence jsonb not null, closed_at timestamptz not null default clock_timestamp()
);
alter table v4_channel_admin_private.v2_dispatch enable row level security;
alter table v4_channel_admin_private.v2_receipts enable row level security;
revoke all on v4_channel_admin_private.v2_dispatch,v4_channel_admin_private.v2_receipts from public,anon,authenticated,service_role;
create or replace function public.v4_channel_v2_resolution_context(p_order uuid,p_outcome integer)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare d public.v4_offchain_delivery%rowtype; o public.v4_offchain_orders%rowtype; i v4_channel_admin_private.v2_intents%rowtype; review jsonb; sent timestamptz; arb text; t timestamptz:=clock_timestamp();
begin
 if p_outcome is null or p_outcome not in (1,2,3) then return null;end if;
 select * into d from public.v4_offchain_delivery where order_id=p_order;
 select * into o from public.v4_offchain_orders where id=p_order;
 select * into i from v4_channel_admin_private.v2_intents where order_id=p_order;
 if d.order_id is null or o.id is null or i.order_id is null or i.state<>'funded' or d.network_global_id<>-3 or o.state<>'pilot_locked' or o.fee_bps<>0
 or d.chat_id is distinct from o.chat_id or i.network_global_id is distinct from d.network_global_id
 or i.evidence->>'orderId' is distinct from p_order::text or i.evidence->>'vault' is distinct from d.vault
 or i.vault<>d.vault or i.evidence->>'evidenceHash' is distinct from d.payment_evidence_hash or i.evidence->>'vaultTransactionHash' is distinct from d.payment_tx_hash
 or i.amount_nano<>o.price_nano+o.reserve_nano or o.reserve_nano<>200000000
 or exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=p_order)
 or exists(select 1 from v4_channel_admin_private.execution_holds where scope in ('admin_money','order:'||p_order::text) or scope=case when p_outcome=1 then 'settlement' when p_outcome=2 then 'refund' else 'admin_money' end or p_outcome=3 and scope in ('settlement','refund'))
 then return null;end if;
 arb:=case p_outcome when 1 then 'settlement' when 2 then 'refund' else 'split' end;
 if exists(select 1 from v4_channel_admin_private.arbitration a where a.order_id=p_order and (a.outcome<>arb or a.expires_at is null or a.expires_at<=t)) then return null;end if;
 if p_outcome=3 then
  review:=public.v4_channel_v2_approved_split(p_order);
  if review is null or d.funded_at>t-interval '25 hours' then return null;end if;
 else
  if public.v4_channel_v2_approved_split(p_order) is not null then return null;end if;
  if d.observed_at is null or d.observed_at<t-interval '2 minutes' or d.observed_at>t then return null;end if;
  if p_outcome=1 and (d.state<>'delivery_review' or d.observation is distinct from 'recipient_owner') then return null;end if;
  if p_outcome=2 then
   select n.sent_at into sent from public.v4_offchain_delivery_notices n where n.order_id=p_order and n.kind='cancel';
   if d.state<>'refund_review' or d.observation is distinct from 'seller_owner' or d.recipient_seen_at is not null or d.cancellation_requested_at is null or d.cancellation_requested_at<d.funded_at+interval '24 hours' or sent is null or sent<d.cancellation_requested_at or d.cancellation_notice_at is null or d.cancellation_notice_at<sent or d.observed_at<d.cancellation_notice_at+interval '1 hour' or d.funded_at>t-interval '25 hours' then return null;end if;
  end if;
  review:=jsonb_build_object('observation',d.observation,'revision',d.revision,'observedAt',floor(extract(epoch from d.observed_at))::bigint,'recipientSeenAt',d.recipient_seen_at,'requestedAt',floor(extract(epoch from d.cancellation_requested_at))::bigint,'noticeAt',floor(extract(epoch from d.cancellation_notice_at))::bigint,'sentAt',floor(extract(epoch from sent))::bigint);
 end if;
 return jsonb_build_object('outcome',p_outcome,'payment',i.evidence,'review',review);
end $fn$;
-- This is a durable reconciliation binding, not a signature verifier. Only
-- the trusted owner-side coordinator may call after verifying 3/3 signatures.
-- No caller in the production/legacy worker invokes it.
create or replace function public.v4_channel_v2_admit_reviewed_dispatch(p_order uuid,p_context jsonb,p_statement text,p_decision_hash text,p_agreement_hash text,p_issued bigint,p_expires bigint)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare outcome integer; t bigint; live jsonb;
begin
 if p_context is null or p_statement is null or p_statement !~ '^[a-f0-9]{64}$' or p_statement=repeat('0',64) or p_decision_hash is null or p_decision_hash !~ '^[a-f0-9]{64}$' or p_decision_hash=repeat('0',64) or p_agreement_hash is null or p_agreement_hash !~ '^[a-f0-9]{64}$' then return false;end if;
 if p_order is null or jsonb_typeof(p_context) is distinct from 'object' or coalesce(p_context->>'outcome','') not in ('1','2','3') then return false;end if;
 outcome:=(p_context->>'outcome')::integer;
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then return false;end if;
 perform 1 from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 perform 1 from v4_channel_admin_private.v2_intents where order_id=p_order for share;
 if not found then return false;end if;
 t:=floor(extract(epoch from clock_timestamp()));
 live:=public.v4_channel_v2_resolution_context(p_order,outcome);
 if live is null or live is distinct from p_context or p_issued is null or p_expires is null or p_issued>t or p_issued<t-120 or p_expires<=t+30 or p_expires>p_issued+900 then return false;end if;
 if outcome=3 then
  if p_agreement_hash=repeat('0',64) or p_expires>(live->'review'->>'expiresAt')::bigint then return false;end if;
 elsif p_agreement_hash<>repeat('0',64) then return false;end if;
 insert into v4_channel_admin_private.dispatch_admissions(order_id,outcome,statement_hash) values(p_order,case outcome when 1 then 'settlement' when 2 then 'refund' else 'split' end,p_statement);
 insert into v4_channel_admin_private.v2_dispatch(order_id,outcome,statement_hash,decision_evidence_hash,agreement_hash,issued_at,expires_at,context) values(p_order,outcome,p_statement,p_decision_hash,p_agreement_hash,p_issued,p_expires,live);
 return true;
end $fn$;
alter table public.v4_offchain_delivery drop constraint v4_offchain_delivery_state_check;
alter table public.v4_offchain_delivery add constraint v4_offchain_delivery_state_check check(state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed','settled','refunded','split_settled'));
alter table public.v4_offchain_orders drop constraint v4_offchain_orders_state_check;
alter table public.v4_offchain_orders add constraint v4_offchain_orders_state_check check(state in ('reserved','cancelled','expired','invalidated','pilot_locked','settled','refunded','split_settled'));
create or replace function public.v4_channel_v2_close_resolution(p_order uuid,p_evidence jsonb)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare a v4_channel_admin_private.v2_dispatch%rowtype; d public.v4_offchain_delivery%rowtype; o public.v4_offchain_orders%rowtype; old jsonb; terminal text; expected jsonb; r jsonb; e jsonb; buyer bigint; seller bigint; n integer;
begin
 if p_order is null or jsonb_typeof(p_evidence) is distinct from 'object' then raise exception 'V2 receipt binding mismatch';end if;
 perform 1 from public.v4_offchain_channels where chat_id=(select chat_id from public.v4_offchain_orders where id=p_order) for update;
 if not found then raise exception 'V2 receipt binding mismatch';end if;
 select * into o from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'V2 receipt binding mismatch';end if;
 select * into d from public.v4_offchain_delivery where order_id=p_order for update;
 if not found or d.chat_id is distinct from o.chat_id then raise exception 'V2 receipt binding mismatch';end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 select * into a from v4_channel_admin_private.v2_dispatch where order_id=p_order for share;
 if not found then raise exception 'No V2 dispatch admission';end if;
 terminal:=case a.outcome when 1 then 'settled' when 2 then 'refunded' else 'split_settled' end;
 select evidence into old from v4_channel_admin_private.v2_receipts where order_id=p_order;
 if found then
  if old is distinct from p_evidence or o.state<>terminal or d.state<>terminal then raise exception 'Conflicting V2 receipt';end if;return true;
 end if;
 if o.state is distinct from 'pilot_locked' or d.network_global_id<>-3 or d.state in ('settled','refunded','split_settled') or d.vault is distinct from a.context->'payment'->>'vault' or d.payment_evidence_hash is distinct from a.context->'payment'->>'evidenceHash'
 or a.context->'payment'->>'orderId' is distinct from p_order::text or d.payment_tx_hash is distinct from a.context->'payment'->>'vaultTransactionHash'
 or p_evidence->>'orderId' is distinct from p_order::text or p_evidence->>'escrowVersion' is distinct from '2' or p_evidence->>'networkGlobalId' is distinct from '-3' or p_evidence->>'vault' is distinct from d.vault or p_evidence->>'outcome' is distinct from a.outcome::text
 or p_evidence->>'statementHash' is distinct from a.statement_hash or p_evidence->>'decisionEvidenceHash' is distinct from a.decision_evidence_hash or p_evidence->>'agreementHash' is distinct from a.agreement_hash or p_evidence->>'paymentEvidenceHash' is distinct from d.payment_evidence_hash
 or p_evidence->>'historicalReceiptsAuthenticated' is distinct from 'true' or p_evidence->>'mayBroadcast' is distinct from 'false' or p_evidence->>'mayCloseOrder' is distinct from 'false'
 or coalesce(p_evidence->>'dispatchTransactionHash','') !~ '^[a-f0-9]{64}$' or p_evidence->>'dispatchTransactionHash'=repeat('0',64) or p_evidence->>'dispatchTransactionHash'=d.payment_tx_hash
 or coalesce(p_evidence->>'evidenceHash','') !~ '^[a-f0-9]{64}$' or p_evidence->>'evidenceHash'=repeat('0',64)
 or coalesce(p_evidence->>'dispatchAt','') !~ '^[0-9]{1,12}$' then raise exception 'V2 receipt binding mismatch';end if;
 if (p_evidence->>'dispatchAt')::bigint not between a.issued_at and a.expires_at or (p_evidence->>'dispatchAt')::bigint>floor(extract(epoch from clock_timestamp()))+5
 or jsonb_typeof(p_evidence->'receipts') is distinct from 'array' then raise exception 'V2 receipt binding mismatch';end if;
 if a.outcome=1 then
  expected:=jsonb_build_array(jsonb_build_object('kind',1,'destination',o.seller_wallet,'amountNano',o.price_nano::text),jsonb_build_object('kind',3,'destination',o.buyer_wallet,'amountNano',o.reserve_nano::text));
 elsif a.outcome=2 then
  expected:=jsonb_build_array(jsonb_build_object('kind',4,'destination',o.buyer_wallet,'amountNano',(o.price_nano+o.reserve_nano)::text));
 else
  buyer:=(a.context->'review'->>'buyerPrincipalNano')::bigint; seller:=(a.context->'review'->>'sellerPrincipalNano')::bigint;
  if buyer is null or seller is null or buyer<0 or seller<0 or buyer+seller<>o.price_nano then raise exception 'Split principal mismatch';end if;
  expected:=jsonb_build_array(jsonb_build_object('kind',5,'destination',o.buyer_wallet,'amountNano',(buyer+o.reserve_nano)::text));
  if seller>0 then expected:=expected||jsonb_build_array(jsonb_build_object('kind',6,'destination',o.seller_wallet,'amountNano',seller::text));end if;
 end if;
 if jsonb_array_length(p_evidence->'receipts')<>jsonb_array_length(expected) then raise exception 'Wrong V2 receipt count';end if;
 for e in select value from jsonb_array_elements(expected) loop
  select count(*) into n from jsonb_array_elements(p_evidence->'receipts') x where x->>'kind'=e->>'kind';
  if n<>1 then raise exception 'Missing or duplicate V2 payout';end if;
  select x into r from jsonb_array_elements(p_evidence->'receipts') x where x->>'kind'=e->>'kind';
  if r->>'destination' is distinct from e->>'destination' or r->>'amountNano' is distinct from e->>'amountNano' or r->>'creditedNano' is distinct from e->>'amountNano' or coalesce(r->>'transactionHash','') !~ '^[a-f0-9]{64}$' or coalesce(r->>'messageHash','') !~ '^[a-f0-9]{64}$' or r->>'transactionHash' in (p_evidence->>'dispatchTransactionHash',d.payment_tx_hash,repeat('0',64)) or r->>'messageHash'=repeat('0',64) then raise exception 'Wrong V2 payout receipt';end if;
 end loop;
 if (select count(distinct x->>'transactionHash') from jsonb_array_elements(p_evidence->'receipts') x)<>jsonb_array_length(expected) or (select count(distinct x->>'messageHash') from jsonb_array_elements(p_evidence->'receipts') x)<>jsonb_array_length(expected) then raise exception 'Duplicate payout proof';end if;
 -- The shared resolution gate serializes cross-order receipt consumption.
 if exists(select 1 from v4_channel_admin_private.v2_receipts prior
   cross join lateral jsonb_array_elements(prior.evidence->'receipts') x
   where prior.order_id<>p_order and (x->>'transactionHash'=p_evidence->>'dispatchTransactionHash'
    or exists(select 1 from jsonb_array_elements(p_evidence->'receipts') y
      where y->>'transactionHash' in (prior.dispatch_tx_hash,x->>'transactionHash') or y->>'messageHash'=x->>'messageHash'))) then
  raise exception 'V2 payout evidence already consumed';
 end if;
 insert into v4_channel_admin_private.v2_receipts(order_id,vault,outcome,dispatch_tx_hash,evidence_hash,evidence) values(p_order,d.vault,a.outcome,p_evidence->>'dispatchTransactionHash',p_evidence->>'evidenceHash',p_evidence);
 update public.v4_offchain_orders set state=terminal where id=p_order;
 update public.v4_offchain_delivery set state=terminal,revision=gen_random_uuid() where order_id=p_order;
 return true;
end $fn$;
create or replace function public.v4_offchain_guard_settled_delivery()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if old.state in ('settled','refunded','split_settled') then
  if new is distinct from old then raise exception 'Terminal delivery immutable';end if;
 elsif old.recipient_seen_at is not null and new.recipient_seen_at is distinct from old.recipient_seen_at then
  raise exception 'Recipient observation cannot be erased';
 elsif new.state in ('settled','refunded','split_settled') and exists(select 1 from v4_channel_admin_private.v2_enrollment where order_id=new.order_id) then
  if not exists(select 1 from v4_channel_admin_private.v2_receipts r where r.order_id=new.order_id and r.vault=new.vault and r.outcome=case new.state when 'settled' then 1 when 'refunded' then 2 else 3 end) then raise exception 'V2 receipt required';end if;
 elsif new.state='split_settled' then raise exception 'V2 receipt required';
 elsif new.state='settled' then
  if not exists(select 1 from public.v4_offchain_testnet_settlements s where s.order_id=new.order_id and s.vault=new.vault) then raise exception 'Settlement receipt required';end if;
 elsif new.state='refunded' then
  if not exists(select 1 from public.v4_offchain_testnet_refunds r where r.order_id=new.order_id and r.vault=new.vault) then raise exception 'Refund receipt required';end if;
 end if;
 return new;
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
 where order_id=p_order and revision=p_revision and state not in ('settled','refunded','split_settled');
 return found;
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
   v.outcome as v2_outcome,v.dispatch_tx_hash as v2_dispatch_tx_hash,v.evidence_hash as v2_evidence_hash,v.closed_at as v2_closed_at,v.evidence->'receipts' as v2_receipts,
   s.dispatch_tx_hash as settlement_tx_hash,s.seller_tx_hash,s.buyer_tx_hash as settlement_buyer_tx_hash,s.evidence_hash as settlement_evidence_hash,s.settled_at,
   r.dispatch_tx_hash as refund_tx_hash,r.buyer_tx_hash as refund_buyer_tx_hash,r.evidence_hash as refund_evidence_hash,r.refunded_at,
   (exists(select 1 from v4_channel_admin_private.appeals a where a.order_id=o.id and not exists(select 1 from v4_channel_admin_private.appeal_decisions k where k.appeal_id=a.id))) as has_pending_appeal,
   (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner')))) as needs_review
   from public.v4_offchain_orders o left join public.v4_offchain_delivery d on d.order_id=o.id
   left join public.v4_offchain_testnet_settlements s on s.order_id=o.id
   left join public.v4_offchain_testnet_refunds r on r.order_id=o.id
   left join v4_channel_admin_private.v2_receipts v on v.order_id=o.id
   where (p_filter='all' or (p_filter='appeals' and exists(select 1 from v4_channel_admin_private.appeals a where a.order_id=o.id and not exists(select 1 from v4_channel_admin_private.appeal_decisions k where k.appeal_id=a.id))) or (p_filter='exceptions' and (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner'))))) or
    p_filter=coalesce(d.state,case when o.state='reserved' and o.expires_at<=now() then 'expired' else o.state end))
   and (q='' or strpos(lower(concat_ws(' ',o.id::text,o.chat_id,o.username,o.buyer_telegram_id,o.seller_telegram_id,o.recipient_username,o.buyer_wallet,o.seller_wallet,d.vault,d.payment_tx_hash,s.dispatch_tx_hash,r.dispatch_tx_hash,v.dispatch_tx_hash)),q)>0)
   order by o.created_at desc,o.id limit 51 offset p_offset
  ) x;
 end if;
 return jsonb_build_object('items',result,'observed_at',now());
end $$;


revoke all on function public.v4_channel_v2_resolution_context(uuid,integer),public.v4_channel_v2_admit_reviewed_dispatch(uuid,jsonb,text,text,text,bigint,bigint),public.v4_channel_v2_close_resolution(uuid,jsonb) from public,anon,authenticated,service_role;
commit;
