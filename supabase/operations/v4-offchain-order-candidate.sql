begin;
-- P3.6 isolated TESTNET projection. Not a migration or real trade admission.
-- No writes to v4_offchain_orders, delivery, notices, balances or listings.
create table public.v4_offchain_order_candidates(
 candidate_id uuid primary key default gen_random_uuid(),
 attempt_id uuid not null unique references public.v4_offchain_payment_attempts(attempt_id) on delete restrict,
 review_id uuid not null unique references public.v4_offchain_signing_jobs(review_id) on delete restrict,
 intent_id uuid not null unique references public.v4_offchain_purchase_intents(id) on delete restrict,
 chain_event_id bigint not null unique references public.v4_offchain_chain_review_events(event_id) on delete restrict,
 network_global_id integer not null default -3 check(network_global_id=-3),
 chat_id text not null unique,
 asset_commitment text not null unique check(asset_commitment ~ '^[0-9a-f]{64}$'),
 admission text not null unique check(admission ~ '^0:[0-9a-f]{64}$'),
 buyer_tx_hash text not null unique check(buyer_tx_hash ~ '^[0-9a-f]{64}$'),
 admission_tx_hash text not null unique check(admission_tx_hash ~ '^[0-9a-f]{64}$'),
 message_hash text not null unique check(message_hash ~ '^[0-9a-f]{64}$'),
 body_hash text not null check(body_hash ~ '^[0-9a-f]{64}$'),
 quote_hash text not null check(quote_hash ~ '^[0-9a-f]{64}$'),
 historical_evidence_hash text not null unique check(historical_evidence_hash ~ '^[0-9a-f]{64}$'),
 initial_archive_hash text not null check(initial_archive_hash ~ '^[0-9a-f]{64}$'),
 funded_at_epoch bigint not null check(funded_at_epoch>0),
 price_nano bigint not null check(price_nano between 1 and 999999999999999999),
 reserve_nano bigint not null check(reserve_nano=200000000),
 fee_bps integer not null check(fee_bps between 0 and 500),
 created_at timestamptz not null default clock_timestamp(),
 fixture_only boolean not null default true check(fixture_only),
 payment_confirmed boolean not null default false check(not payment_confirmed),
 real_order_created boolean not null default false check(not real_order_created)
);
create table public.v4_offchain_order_candidate_events(
 event_id bigint generated always as identity primary key,
 candidate_id uuid not null references public.v4_offchain_order_candidates(candidate_id) on delete restrict,
 chain_event_id bigint not null references public.v4_offchain_chain_review_events(event_id) on delete restrict,
 request_id uuid not null unique,
 state text not null check(state in ('awaiting_delivery_simulation','delivery_review','cancel_review','disputed','quarantined')),
 action text not null check(action in ('created','simulate_recipient_owner','simulate_seller_owner','simulate_unknown_owner','simulate_cancel_request','chain_quarantine')),
 simulated_observation_hash text check(simulated_observation_hash ~ '^[0-9a-f]{64}$' and simulated_observation_hash<>repeat('0',64)),
 created_at timestamptz not null default clock_timestamp(),
 check((action in ('created','chain_quarantine') and simulated_observation_hash is null) or (action not in ('created','chain_quarantine') and simulated_observation_hash is not null))
);
create index v4_offchain_order_candidate_latest on public.v4_offchain_order_candidate_events(candidate_id,event_id desc);
alter table public.v4_offchain_order_candidates enable row level security;
alter table public.v4_offchain_order_candidate_events enable row level security;
revoke all on public.v4_offchain_order_candidates,public.v4_offchain_order_candidate_events from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_order_candidates,public.v4_offchain_order_candidate_events to service_role;
revoke all on sequence public.v4_offchain_order_candidate_events_event_id_seq from public,anon,authenticated,service_role;
grant usage on sequence public.v4_offchain_order_candidate_events_event_id_seq to service_role;

-- Read the latest *chain* event, never merely the initial successful observation.
-- This is a nonpayable internal projection, not a claim of independent live signing.
create function public.v4_offchain_candidate_chain_matches(p_attempt uuid,p_event bigint,p_archive text)
returns boolean language plpgsql stable security invoker set search_path='' as $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; c public.v4_offchain_chain_review_events%rowtype; e jsonb;
begin
 select * into a from public.v4_offchain_payment_attempts where attempt_id=p_attempt;
 if not found then return false;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 if not found then return false;end if;
 select * into c from public.v4_offchain_chain_review_events where attempt_id=p_attempt order by event_id desc limit 1;
 if not found or c.event_id is distinct from p_event or c.status<>'review_only' then return false;end if;
 e:=c.evidence;
 if p_archive is null or p_archive !~ '^[0-9a-f]{64}$' or p_archive=repeat('0',64) or e->>'archiveHash' is distinct from p_archive
  or e->'networkGlobalId' is distinct from '-3'::jsonb or j.request->'networkGlobalId' is distinct from '-3'::jsonb
  or j.snapshot->'registry_network' is distinct from '-3'::jsonb or j.snapshot->>'intent_id' is distinct from a.intent_id::text
  or j.snapshot->>'buyer_id' is distinct from a.buyer_id
  or e->>'reviewId' is distinct from a.review_id::text or e->>'admission' is distinct from j.snapshot->>'admission_address'
  or e->>'bodyHash' is distinct from a.body_hash or e->>'quoteHash' is distinct from j.request->>'quoteHash'
  or coalesce(j.snapshot->>'price_nano','') !~ '^[1-9][0-9]{0,17}$'
  or j.snapshot->>'reserve_nano' is distinct from '200000000'
  or e->>'classification' is distinct from 'authenticated_historical_review_only'
  or e->'historicalPaymentAuthenticated' is distinct from 'true'::jsonb or e->'latestAdmissionStateVerified' is distinct from 'true'::jsonb
  or e->'reviewDepthSatisfied' is distinct from 'true'::jsonb or e->'independentLiveSignerEvidenceVerified' is distinct from 'false'::jsonb
  or e->'paymentConfirmed' is distinct from 'false'::jsonb or e->'mayMarkPaid' is distinct from 'false'::jsonb
  or e->'mayBroadcast' is distinct from 'false'::jsonb or e->'maySign' is distinct from 'false'::jsonb
  or e->'mayNotifyDelivery' is distinct from 'false'::jsonb or e->'refundAuthorized' is distinct from 'false'::jsonb
  or coalesce(e->>'headTime','') !~ '^[1-9][0-9]{9,10}$' or coalesce(e->>'depth','') !~ '^[1-9][0-9]{0,9} return false;end if;
 if (e->>'fundedAt')::bigint>(e->>'headTime')::bigint or (e->>'depth')::bigint<12 or (e->>'headTime')::bigint not between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())+5
  or e->>'amountNano' is distinct from ((j.snapshot->>'price_nano')::numeric+200000000)::text then return false;end if;
 if (select count(*) from public.v4_offchain_chain_hash_claims h where h.attempt_id=p_attempt and
 ((h.kind='buyer_transaction' and h.chain_hash=e->>'buyerTransactionHash') or
  (h.kind='admission_transaction' and h.chain_hash=e->>'admissionTransactionHash') or
  (h.kind='message' and h.chain_hash=e->>'messageHash')))<>3 then return false;end if;
 return true;
end $fn$;

create function public.v4_offchain_read_order_candidate(p_candidate uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('candidateId',o.candidate_id,'attemptId',o.attempt_id,'eventId',s.event_id::text,'chainEventId',c.event_id::text,
 'state',case when s.state='quarantined' or c.status='quarantined' then 'quarantined'
 when not public.v4_offchain_candidate_chain_matches(o.attempt_id,c.event_id,c.evidence->>'archiveHash')
 or c.evidence->>'historicalEvidenceHash' is distinct from o.historical_evidence_hash then 'evidence_refresh_required' else s.state end,
 'fixtureOnly',true,'networkGlobalId',-3,'paymentConfirmed',false,'realOrderCreated',false,'mayMarkPaid',false,'mayBroadcast',false,'mayNotifyDelivery',false,'refundAuthorized',false)
 from public.v4_offchain_order_candidates o
 join lateral (select * from public.v4_offchain_order_candidate_events where candidate_id=o.candidate_id order by event_id desc limit 1) s on true
 join lateral (select * from public.v4_offchain_chain_review_events where attempt_id=o.attempt_id order by event_id desc limit 1) c on true
 where o.candidate_id=p_candidate
$fn$;

-- Same lock as P3.5 journal: no intervening conflict between validation and insert.
-- Caller cannot submit order terms/recipient/amount or a fabricated state.
create function public.v4_offchain_create_order_candidate(p_attempt uuid,p_chain_event bigint,p_archive text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; c public.v4_offchain_chain_review_events%rowtype; id uuid; e jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 if not public.v4_offchain_candidate_chain_matches(p_attempt,p_chain_event,p_archive) then return null;end if;
 select * into strict a from public.v4_offchain_payment_attempts where attempt_id=p_attempt;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 select * into strict c from public.v4_offchain_chain_review_events where event_id=p_chain_event and attempt_id=p_attempt;
 e:=c.evidence;
 select candidate_id into id from public.v4_offchain_order_candidates where attempt_id=p_attempt and historical_evidence_hash=e->>'historicalEvidenceHash' and buyer_tx_hash=e->>'buyerTransactionHash' and admission_tx_hash=e->>'admissionTransactionHash' and message_hash=e->>'messageHash';
 if found then return public.v4_offchain_read_order_candidate(id);end if;
 if coalesce(j.snapshot->>'asset_commitment','') !~ '^[0-9a-f]{64}$'
  or coalesce(j.snapshot->>'chat_id','') !~ '^-[1-9][0-9]{0,19}$'
  or coalesce(j.snapshot->>'fee_bps','') !~ '^[0-9]{1,3}$' then return null;end if;
 if (j.snapshot->>'fee_bps')::int>500 then return null;end if;
 insert into public.v4_offchain_order_candidates(attempt_id,review_id,intent_id,chain_event_id,chat_id,asset_commitment,admission,buyer_tx_hash,admission_tx_hash,message_hash,body_hash,quote_hash,historical_evidence_hash,initial_archive_hash,funded_at_epoch,price_nano,reserve_nano,fee_bps)
 values(a.attempt_id,a.review_id,a.intent_id,c.event_id,j.snapshot->>'chat_id',j.snapshot->>'asset_commitment',e->>'admission',e->>'buyerTransactionHash',e->>'admissionTransactionHash',e->>'messageHash',a.body_hash,e->>'quoteHash',e->>'historicalEvidenceHash',p_archive,(e->>'fundedAt')::bigint,(j.snapshot->>'price_nano')::bigint,200000000,(j.snapshot->>'fee_bps')::int)
 on conflict do nothing returning candidate_id into id;
 if id is null then return null;end if;
 insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action)
 values(id,c.event_id,id,'awaiting_delivery_simulation','created');
 return public.v4_offchain_read_order_candidate(id);
end $fn$;

-- Simulation only. No "delivered", "refunded", "settled" or notification state.
-- Latest event CAS plus globally unique request ID. Quarantine is terminal.
create function public.v4_offchain_advance_order_candidate(p_candidate uuid,p_previous bigint,p_chain_event bigint,p_archive text,p_request uuid,p_action text,p_observation_hash text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare o public.v4_offchain_order_candidates%rowtype; s public.v4_offchain_order_candidate_events%rowtype; c public.v4_offchain_chain_review_events%rowtype; prior public.v4_offchain_order_candidate_events%rowtype; next_state text;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 select * into o from public.v4_offchain_order_candidates where candidate_id=p_candidate;
 if not found then return null;end if;
 select * into strict s from public.v4_offchain_order_candidate_events where candidate_id=p_candidate order by event_id desc limit 1;
 select * into strict c from public.v4_offchain_chain_review_events where attempt_id=o.attempt_id order by event_id desc limit 1;
 if s.state='quarantined' then return public.v4_offchain_read_order_candidate(p_candidate);end if;
 if c.status='quarantined' then
  insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action)
  values(p_candidate,c.event_id,gen_random_uuid(),'quarantined','chain_quarantine');
  return public.v4_offchain_read_order_candidate(p_candidate);
 end if;
 if not public.v4_offchain_candidate_chain_matches(o.attempt_id,p_chain_event,p_archive)
  or c.evidence->>'historicalEvidenceHash' is distinct from o.historical_evidence_hash
  or c.evidence->>'buyerTransactionHash' is distinct from o.buyer_tx_hash
  or c.evidence->>'admissionTransactionHash' is distinct from o.admission_tx_hash
  or c.evidence->>'messageHash' is distinct from o.message_hash then return null;end if;
 if p_request is null or p_action is null or coalesce(p_observation_hash,'') !~ '^[0-9a-f]{64}$' or p_observation_hash=repeat('0',64) then return null;end if;
 select * into prior from public.v4_offchain_order_candidate_events where request_id=p_request;
 if found then
  if prior.candidate_id=p_candidate and prior.event_id=s.event_id and prior.chain_event_id=p_chain_event and prior.action=p_action and prior.simulated_observation_hash=p_observation_hash then return public.v4_offchain_read_order_candidate(p_candidate);end if;
  return null;
 end if;
 if s.event_id is distinct from p_previous then return null;end if;
 next_state:=case
 when s.state='awaiting_delivery_simulation' and p_action='simulate_recipient_owner' then 'delivery_review'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_cancel_request' then 'cancel_review'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_unknown_owner' then 'disputed'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_seller_owner' then 'awaiting_delivery_simulation'
 when s.state='cancel_review' and p_action in ('simulate_recipient_owner','simulate_unknown_owner') then 'disputed'
 when s.state='delivery_review' and p_action in ('simulate_seller_owner','simulate_unknown_owner') then 'disputed'
 else null end;
 if next_state is null then return null;end if;
 insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action,simulated_observation_hash)
 values(p_candidate,p_chain_event,p_request,next_state,p_action,p_observation_hash);
 return public.v4_offchain_read_order_candidate(p_candidate);
end $fn$;
revoke all on function public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) to service_role;
commit;
 or coalesce(e->>'fundedAt','') !~ '^[1-9][0-9]{9,10} return false;end if;
 if (e->>'depth')::bigint<12 or (e->>'headTime')::bigint not between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())+5
  or e->>'amountNano' is distinct from ((j.snapshot->>'price_nano')::numeric+200000000)::text then return false;end if;
 if (select count(*) from public.v4_offchain_chain_hash_claims h where h.attempt_id=p_attempt and
 ((h.kind='buyer_transaction' and h.chain_hash=e->>'buyerTransactionHash') or
  (h.kind='admission_transaction' and h.chain_hash=e->>'admissionTransactionHash') or
  (h.kind='message' and h.chain_hash=e->>'messageHash')))<>3 then return false;end if;
 return true;
end $fn$;

create function public.v4_offchain_read_order_candidate(p_candidate uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('candidateId',o.candidate_id,'attemptId',o.attempt_id,'eventId',s.event_id::text,'chainEventId',c.event_id::text,
 'state',case when s.state='quarantined' or c.status='quarantined' then 'quarantined'
 when not public.v4_offchain_candidate_chain_matches(o.attempt_id,c.event_id,c.evidence->>'archiveHash')
 or c.evidence->>'historicalEvidenceHash' is distinct from o.historical_evidence_hash then 'evidence_refresh_required' else s.state end,
 'fixtureOnly',true,'networkGlobalId',-3,'paymentConfirmed',false,'realOrderCreated',false,'mayMarkPaid',false,'mayBroadcast',false,'mayNotifyDelivery',false,'refundAuthorized',false)
 from public.v4_offchain_order_candidates o
 join lateral (select * from public.v4_offchain_order_candidate_events where candidate_id=o.candidate_id order by event_id desc limit 1) s on true
 join lateral (select * from public.v4_offchain_chain_review_events where attempt_id=o.attempt_id order by event_id desc limit 1) c on true
 where o.candidate_id=p_candidate
$fn$;

-- Same lock as P3.5 journal: no intervening conflict between validation and insert.
-- Caller cannot submit order terms/recipient/amount or a fabricated state.
create function public.v4_offchain_create_order_candidate(p_attempt uuid,p_chain_event bigint,p_archive text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; c public.v4_offchain_chain_review_events%rowtype; id uuid; e jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 if not public.v4_offchain_candidate_chain_matches(p_attempt,p_chain_event,p_archive) then return null;end if;
 select * into strict a from public.v4_offchain_payment_attempts where attempt_id=p_attempt;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 select * into strict c from public.v4_offchain_chain_review_events where event_id=p_chain_event and attempt_id=p_attempt;
 e:=c.evidence;
 select candidate_id into id from public.v4_offchain_order_candidates where attempt_id=p_attempt and historical_evidence_hash=e->>'historicalEvidenceHash' and buyer_tx_hash=e->>'buyerTransactionHash' and admission_tx_hash=e->>'admissionTransactionHash' and message_hash=e->>'messageHash';
 if found then return public.v4_offchain_read_order_candidate(id);end if;
 if coalesce(j.snapshot->>'asset_commitment','') !~ '^[0-9a-f]{64}$'
  or coalesce(j.snapshot->>'chat_id','') !~ '^-[1-9][0-9]{0,19}$'
  or coalesce(j.snapshot->>'fee_bps','') !~ '^[0-9]{1,3}$' then return null;end if;
 if (j.snapshot->>'fee_bps')::int>500 then return null;end if;
 insert into public.v4_offchain_order_candidates(attempt_id,review_id,intent_id,chain_event_id,chat_id,asset_commitment,admission,buyer_tx_hash,admission_tx_hash,message_hash,body_hash,quote_hash,historical_evidence_hash,initial_archive_hash,price_nano,reserve_nano,fee_bps)
 values(a.attempt_id,a.review_id,a.intent_id,c.event_id,j.snapshot->>'chat_id',j.snapshot->>'asset_commitment',e->>'admission',e->>'buyerTransactionHash',e->>'admissionTransactionHash',e->>'messageHash',a.body_hash,e->>'quoteHash',e->>'historicalEvidenceHash',p_archive,(j.snapshot->>'price_nano')::bigint,200000000,(j.snapshot->>'fee_bps')::int)
 on conflict do nothing returning candidate_id into id;
 if id is null then return null;end if;
 insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action)
 values(id,c.event_id,id,'awaiting_delivery_simulation','created');
 return public.v4_offchain_read_order_candidate(id);
end $fn$;

-- Simulation only. No "delivered", "refunded", "settled" or notification state.
-- Latest event CAS plus globally unique request ID. Quarantine is terminal.
create function public.v4_offchain_advance_order_candidate(p_candidate uuid,p_previous bigint,p_chain_event bigint,p_archive text,p_request uuid,p_action text,p_observation_hash text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare o public.v4_offchain_order_candidates%rowtype; s public.v4_offchain_order_candidate_events%rowtype; c public.v4_offchain_chain_review_events%rowtype; prior public.v4_offchain_order_candidate_events%rowtype; next_state text;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 select * into o from public.v4_offchain_order_candidates where candidate_id=p_candidate;
 if not found then return null;end if;
 select * into strict s from public.v4_offchain_order_candidate_events where candidate_id=p_candidate order by event_id desc limit 1;
 select * into strict c from public.v4_offchain_chain_review_events where attempt_id=o.attempt_id order by event_id desc limit 1;
 if s.state='quarantined' then return public.v4_offchain_read_order_candidate(p_candidate);end if;
 if c.status='quarantined' then
  insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action)
  values(p_candidate,c.event_id,gen_random_uuid(),'quarantined','chain_quarantine');
  return public.v4_offchain_read_order_candidate(p_candidate);
 end if;
 if not public.v4_offchain_candidate_chain_matches(o.attempt_id,p_chain_event,p_archive)
  or c.evidence->>'historicalEvidenceHash' is distinct from o.historical_evidence_hash
  or c.evidence->>'buyerTransactionHash' is distinct from o.buyer_tx_hash
  or c.evidence->>'admissionTransactionHash' is distinct from o.admission_tx_hash
  or c.evidence->>'messageHash' is distinct from o.message_hash then return null;end if;
 if p_request is null or p_action is null or coalesce(p_observation_hash,'') !~ '^[0-9a-f]{64}$' or p_observation_hash=repeat('0',64) then return null;end if;
 select * into prior from public.v4_offchain_order_candidate_events where request_id=p_request;
 if found then
  if prior.candidate_id=p_candidate and prior.event_id=s.event_id and prior.chain_event_id=p_chain_event and prior.action=p_action and prior.simulated_observation_hash=p_observation_hash then return public.v4_offchain_read_order_candidate(p_candidate);end if;
  return null;
 end if;
 if s.event_id is distinct from p_previous then return null;end if;
 next_state:=case
 when s.state='awaiting_delivery_simulation' and p_action='simulate_recipient_owner' then 'delivery_review'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_cancel_request' then 'cancel_review'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_unknown_owner' then 'disputed'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_seller_owner' then 'awaiting_delivery_simulation'
 when s.state='cancel_review' and p_action in ('simulate_recipient_owner','simulate_unknown_owner') then 'disputed'
 when s.state='delivery_review' and p_action in ('simulate_seller_owner','simulate_unknown_owner') then 'disputed'
 else null end;
 if next_state is null then return null;end if;
 insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action,simulated_observation_hash)
 values(p_candidate,p_chain_event,p_request,next_state,p_action,p_observation_hash);
 return public.v4_offchain_read_order_candidate(p_candidate);
end $fn$;
revoke all on function public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) to service_role;
commit;
 then return false;end if;
 if (e->>'depth')::bigint<12 or (e->>'headTime')::bigint not between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())+5
  or e->>'amountNano' is distinct from ((j.snapshot->>'price_nano')::numeric+200000000)::text then return false;end if;
 if (select count(*) from public.v4_offchain_chain_hash_claims h where h.attempt_id=p_attempt and
 ((h.kind='buyer_transaction' and h.chain_hash=e->>'buyerTransactionHash') or
  (h.kind='admission_transaction' and h.chain_hash=e->>'admissionTransactionHash') or
  (h.kind='message' and h.chain_hash=e->>'messageHash')))<>3 then return false;end if;
 return true;
end $fn$;

create function public.v4_offchain_read_order_candidate(p_candidate uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('candidateId',o.candidate_id,'attemptId',o.attempt_id,'eventId',s.event_id::text,'chainEventId',c.event_id::text,
 'state',case when s.state='quarantined' or c.status='quarantined' then 'quarantined'
 when not public.v4_offchain_candidate_chain_matches(o.attempt_id,c.event_id,c.evidence->>'archiveHash')
 or c.evidence->>'historicalEvidenceHash' is distinct from o.historical_evidence_hash then 'evidence_refresh_required' else s.state end,
 'fixtureOnly',true,'networkGlobalId',-3,'paymentConfirmed',false,'realOrderCreated',false,'mayMarkPaid',false,'mayBroadcast',false,'mayNotifyDelivery',false,'refundAuthorized',false)
 from public.v4_offchain_order_candidates o
 join lateral (select * from public.v4_offchain_order_candidate_events where candidate_id=o.candidate_id order by event_id desc limit 1) s on true
 join lateral (select * from public.v4_offchain_chain_review_events where attempt_id=o.attempt_id order by event_id desc limit 1) c on true
 where o.candidate_id=p_candidate
$fn$;

-- Same lock as P3.5 journal: no intervening conflict between validation and insert.
-- Caller cannot submit order terms/recipient/amount or a fabricated state.
create function public.v4_offchain_create_order_candidate(p_attempt uuid,p_chain_event bigint,p_archive text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; c public.v4_offchain_chain_review_events%rowtype; id uuid; e jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 if not public.v4_offchain_candidate_chain_matches(p_attempt,p_chain_event,p_archive) then return null;end if;
 select * into strict a from public.v4_offchain_payment_attempts where attempt_id=p_attempt;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 select * into strict c from public.v4_offchain_chain_review_events where event_id=p_chain_event and attempt_id=p_attempt;
 e:=c.evidence;
 select candidate_id into id from public.v4_offchain_order_candidates where attempt_id=p_attempt and historical_evidence_hash=e->>'historicalEvidenceHash' and buyer_tx_hash=e->>'buyerTransactionHash' and admission_tx_hash=e->>'admissionTransactionHash' and message_hash=e->>'messageHash';
 if found then return public.v4_offchain_read_order_candidate(id);end if;
 if coalesce(j.snapshot->>'asset_commitment','') !~ '^[0-9a-f]{64}$'
  or coalesce(j.snapshot->>'chat_id','') !~ '^-[1-9][0-9]{0,19}$'
  or coalesce(j.snapshot->>'fee_bps','') !~ '^[0-9]{1,3}$' then return null;end if;
 if (j.snapshot->>'fee_bps')::int>500 then return null;end if;
 insert into public.v4_offchain_order_candidates(attempt_id,review_id,intent_id,chain_event_id,chat_id,asset_commitment,admission,buyer_tx_hash,admission_tx_hash,message_hash,body_hash,quote_hash,historical_evidence_hash,initial_archive_hash,price_nano,reserve_nano,fee_bps)
 values(a.attempt_id,a.review_id,a.intent_id,c.event_id,j.snapshot->>'chat_id',j.snapshot->>'asset_commitment',e->>'admission',e->>'buyerTransactionHash',e->>'admissionTransactionHash',e->>'messageHash',a.body_hash,e->>'quoteHash',e->>'historicalEvidenceHash',p_archive,(j.snapshot->>'price_nano')::bigint,200000000,(j.snapshot->>'fee_bps')::int)
 on conflict do nothing returning candidate_id into id;
 if id is null then return null;end if;
 insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action)
 values(id,c.event_id,id,'awaiting_delivery_simulation','created');
 return public.v4_offchain_read_order_candidate(id);
end $fn$;

-- Simulation only. No "delivered", "refunded", "settled" or notification state.
-- Latest event CAS plus globally unique request ID. Quarantine is terminal.
create function public.v4_offchain_advance_order_candidate(p_candidate uuid,p_previous bigint,p_chain_event bigint,p_archive text,p_request uuid,p_action text,p_observation_hash text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare o public.v4_offchain_order_candidates%rowtype; s public.v4_offchain_order_candidate_events%rowtype; c public.v4_offchain_chain_review_events%rowtype; prior public.v4_offchain_order_candidate_events%rowtype; next_state text;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 select * into o from public.v4_offchain_order_candidates where candidate_id=p_candidate;
 if not found then return null;end if;
 select * into strict s from public.v4_offchain_order_candidate_events where candidate_id=p_candidate order by event_id desc limit 1;
 select * into strict c from public.v4_offchain_chain_review_events where attempt_id=o.attempt_id order by event_id desc limit 1;
 if s.state='quarantined' then return public.v4_offchain_read_order_candidate(p_candidate);end if;
 if c.status='quarantined' then
  insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action)
  values(p_candidate,c.event_id,gen_random_uuid(),'quarantined','chain_quarantine');
  return public.v4_offchain_read_order_candidate(p_candidate);
 end if;
 if not public.v4_offchain_candidate_chain_matches(o.attempt_id,p_chain_event,p_archive)
  or c.evidence->>'historicalEvidenceHash' is distinct from o.historical_evidence_hash
  or c.evidence->>'buyerTransactionHash' is distinct from o.buyer_tx_hash
  or c.evidence->>'admissionTransactionHash' is distinct from o.admission_tx_hash
  or c.evidence->>'messageHash' is distinct from o.message_hash then return null;end if;
 if p_request is null or p_action is null or coalesce(p_observation_hash,'') !~ '^[0-9a-f]{64}$' or p_observation_hash=repeat('0',64) then return null;end if;
 select * into prior from public.v4_offchain_order_candidate_events where request_id=p_request;
 if found then
  if prior.candidate_id=p_candidate and prior.event_id=s.event_id and prior.chain_event_id=p_chain_event and prior.action=p_action and prior.simulated_observation_hash=p_observation_hash then return public.v4_offchain_read_order_candidate(p_candidate);end if;
  return null;
 end if;
 if s.event_id is distinct from p_previous then return null;end if;
 next_state:=case
 when s.state='awaiting_delivery_simulation' and p_action='simulate_recipient_owner' then 'delivery_review'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_cancel_request' then 'cancel_review'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_unknown_owner' then 'disputed'
 when s.state='awaiting_delivery_simulation' and p_action='simulate_seller_owner' then 'awaiting_delivery_simulation'
 when s.state='cancel_review' and p_action in ('simulate_recipient_owner','simulate_unknown_owner') then 'disputed'
 when s.state='delivery_review' and p_action in ('simulate_seller_owner','simulate_unknown_owner') then 'disputed'
 else null end;
 if next_state is null then return null;end if;
 insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action,simulated_observation_hash)
 values(p_candidate,p_chain_event,p_request,next_state,p_action,p_observation_hash);
 return public.v4_offchain_read_order_candidate(p_candidate);
end $fn$;
revoke all on function public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_candidate_chain_matches(uuid,bigint,text),public.v4_offchain_read_order_candidate(uuid),public.v4_offchain_create_order_candidate(uuid,bigint,text),public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) to service_role;
commit;
