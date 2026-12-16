begin;
-- Candidate-only P3.6 B. Independently signed observer packets are verified by
-- the trusted operator adapter before this service-only SQL metadata boundary.
-- SQL alone cannot authenticate a Telegram response or observer signature.
create table public.v4_offchain_candidate_delivery_evidence(
 observation_hash text primary key check(observation_hash ~ '^[0-9a-f]{64}$' and observation_hash<>repeat('0',64)),
 candidate_id uuid not null references public.v4_offchain_order_candidates(candidate_id) on delete restrict,
 previous_event_id bigint not null references public.v4_offchain_order_candidate_events(event_id) on delete restrict,
 chain_event_id bigint not null references public.v4_offchain_chain_review_events(event_id) on delete restrict,
 request_id uuid not null unique,
 action text not null check(action in ('observe_ownership','request_cancel')),
 evidence jsonb not null check(jsonb_typeof(evidence)='object' and octet_length(evidence::text)<=8192),
 created_at timestamptz not null default clock_timestamp()
);
create table public.v4_offchain_candidate_observer_claims(
 observation_id uuid primary key,
 packet_hash text not null unique check(packet_hash ~ '^[0-9a-f]{64}$' and packet_hash<>repeat('0',64)),
 observation_hash text not null references public.v4_offchain_candidate_delivery_evidence(observation_hash) on delete restrict
);
alter table public.v4_offchain_candidate_delivery_evidence enable row level security;
alter table public.v4_offchain_candidate_observer_claims enable row level security;
revoke all on public.v4_offchain_candidate_delivery_evidence,public.v4_offchain_candidate_observer_claims from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_candidate_delivery_evidence,public.v4_offchain_candidate_observer_claims to service_role;
-- The original single simulated-hash RPC is no longer callable by the service.
revoke execute on function public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text) from public,anon,authenticated,service_role;

create function public.v4_offchain_review_candidate_delivery(p_candidate uuid,p_previous bigint,p_chain_event bigint,p_archive text,p_request uuid,p_action text,p_evidence jsonb,p_actor uuid,p_session uuid,p_buyer_id text,p_verified_at timestamptz)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare o public.v4_offchain_order_candidates%rowtype; a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; s public.v4_offchain_order_candidate_events%rowtype; c public.v4_offchain_chain_review_events%rowtype; p jsonb; q jsonb; x jsonb; k text; observed text; next_state text; action_name text; ts bigint; previous public.v4_offchain_candidate_delivery_evidence%rowtype;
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
 or c.evidence->>'messageHash' is distinct from o.message_hash
 or c.evidence->>'fundedAt' is distinct from o.funded_at_epoch::text then return null;end if;
 select * into strict a from public.v4_offchain_payment_attempts where attempt_id=o.attempt_id;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=o.review_id;
 if p_request is null or p_action is null or p_action not in ('observe_ownership','request_cancel') or p_evidence is null or jsonb_typeof(p_evidence)<>'object' or octet_length(p_evidence::text)>8192 then return null;end if;
 -- A cancellation is an authenticated request from the existing buyer, not
 -- an observer instruction. Ownership-only reviews carry no user credentials.
 if p_action='request_cancel' then
  if p_actor is distinct from a.buyer_actor or p_buyer_id is distinct from a.buyer_id or not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_buyer_id,p_verified_at),false) then return null;end if;
 elsif p_actor is not null or p_session is not null or p_buyer_id is not null or p_verified_at is not null then return null;end if;
 if p_evidence->>'candidateId' is distinct from o.candidate_id::text or p_evidence->>'attemptId' is distinct from o.attempt_id::text or p_evidence->>'reviewId' is distinct from o.review_id::text
 or p_evidence->>'previousEventId' is distinct from p_previous::text or p_evidence->>'chainEventId' is distinct from p_chain_event::text or p_evidence->>'archiveHash' is distinct from p_archive
 or p_evidence->>'chatId' is distinct from o.chat_id or p_evidence->>'chatType' is distinct from j.snapshot->>'chat_type' or p_evidence->>'username' is distinct from j.snapshot->>'username'
 or p_evidence->>'sellerId' is distinct from j.snapshot->>'seller_id' or p_evidence->>'recipientId' is distinct from j.snapshot->>'recipient_id'
 or p_evidence->'networkGlobalId' is distinct from '-3'::jsonb or p_evidence->'fixtureOnly' is distinct from 'true'::jsonb
 or p_evidence->'independentLiveOwnershipVerified' is distinct from 'false'::jsonb or p_evidence->'paymentConfirmed' is distinct from 'false'::jsonb or p_evidence->'realOrderCreated' is distinct from 'false'::jsonb
 or p_evidence->'mayNotifyDelivery' is distinct from 'false'::jsonb or p_evidence->'mayBroadcast' is distinct from 'false'::jsonb or p_evidence->'refundAuthorized' is distinct from 'false'::jsonb
 or coalesce(p_evidence->>'observationHash','') !~ '^[0-9a-f]{64}$' or p_evidence->>'observationHash'=repeat('0',64)
 or jsonb_typeof(p_evidence->'observers') is distinct from 'array' then return null;end if;
 if jsonb_array_length(p_evidence->'observers')<>2 then return null;end if;
 p:=p_evidence->'observers'->0;q:=p_evidence->'observers'->1;
 ts:=floor(extract(epoch from clock_timestamp()));
 foreach x in array array[p,q] loop
  if coalesce(x->>'sourceId','') !~ '^[a-z][a-z0-9_-]{2,39}$' or coalesce(x->>'botId','') !~ '^[1-9][0-9]{0,15}$'
   or x->>'botId' in (j.snapshot->>'seller_id',j.snapshot->>'recipient_id')
   or coalesce(x->>'observationId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   or coalesce(x->>'packetHash','') !~ '^[0-9a-f]{64}$' or coalesce(x->>'publicKey','') !~ '^[0-9a-f]{64}$'
   or coalesce(x->>'signature','') !~ '^[0-9a-f]{128}$' or coalesce(x->>'observedAt','') !~ '^[1-9][0-9]{9,10}$'
   or coalesce(x->>'sellerStatus','') not in ('creator','administrator','member','restricted','left','kicked')
   or coalesce(x->>'recipientStatus','') not in ('creator','administrator','member','restricted','left','kicked') then return null;end if;
  if x->>'outcome' is distinct from (case when x->>'sellerStatus'='creator' and x->>'recipientStatus'='creator' then 'unknown_owner' when x->>'recipientStatus'='creator' then 'recipient_owner' when x->>'sellerStatus'='creator' then 'seller_owner' else 'other_owner' end) then return null;end if;
 end loop;
 foreach k in array array['sourceId','botId','publicKey','observationId','packetHash'] loop
  if p->>k is not distinct from q->>k then return null;end if;
 end loop;
 observed:=case when p->>'outcome'=q->>'outcome' then p->>'outcome' else 'unknown_owner' end;
 if p_evidence->>'observedOutcome' is distinct from observed then return null;end if;
 -- Exact idempotent replay returns the existing latest event, never a new one.
 select * into previous from public.v4_offchain_candidate_delivery_evidence where request_id=p_request;
 if found then
  if previous.candidate_id=p_candidate and previous.previous_event_id=p_previous and previous.chain_event_id=p_chain_event and previous.action=p_action and previous.evidence=p_evidence and s.request_id=p_request then return public.v4_offchain_read_order_candidate(p_candidate);end if;
  return null;
 end if;
 if s.event_id is distinct from p_previous or (p->>'observedAt')::bigint not between ts-30 and ts or (q->>'observedAt')::bigint not between ts-30 and ts or abs((p->>'observedAt')::bigint-(q->>'observedAt')::bigint)>15 then return null;end if;
 if exists(select 1 from public.v4_offchain_candidate_observer_claims where observation_id in ((p->>'observationId')::uuid,(q->>'observationId')::uuid) or packet_hash in (p->>'packetHash',q->>'packetHash'))
 or exists(select 1 from public.v4_offchain_candidate_delivery_evidence where observation_hash=p_evidence->>'observationHash')
 or exists(select 1 from public.v4_offchain_order_candidate_events where request_id=p_request) then return null;end if;
 if p_action='request_cancel' then
  if s.state<>'awaiting_delivery_simulation' or observed<>'seller_owner' or ts-o.funded_at_epoch<86400 then return null;end if;
  if (select count(*) from public.v4_offchain_candidate_delivery_evidence d join public.v4_offchain_order_candidates z using(candidate_id) join public.v4_offchain_payment_attempts y on y.attempt_id=z.attempt_id where d.action='request_cancel' and y.buyer_id=a.buyer_id and (d.created_at at time zone 'Asia/Shanghai')::date=(clock_timestamp() at time zone 'Asia/Shanghai')::date)>=10 then return null;end if;
  next_state:='cancel_review';action_name:='simulate_cancel_request';
 else
  action_name:=case observed when 'recipient_owner' then 'simulate_recipient_owner' when 'seller_owner' then 'simulate_seller_owner' else 'simulate_unknown_owner' end;
  next_state:=case when s.state='awaiting_delivery_simulation' and observed='recipient_owner' then 'delivery_review'
   when s.state='awaiting_delivery_simulation' and observed='seller_owner' then s.state
   when s.state='awaiting_delivery_simulation' then 'disputed'
   when s.state='cancel_review' and observed<>'seller_owner' then 'disputed'
   when s.state='delivery_review' and observed<>'recipient_owner' then 'disputed' else null end;
  if next_state is null then return null;end if;
 end if;
 insert into public.v4_offchain_candidate_delivery_evidence values(p_evidence->>'observationHash',p_candidate,p_previous,p_chain_event,p_request,p_action,p_evidence,clock_timestamp());
 insert into public.v4_offchain_candidate_observer_claims values((p->>'observationId')::uuid,p->>'packetHash',p_evidence->>'observationHash'),((q->>'observationId')::uuid,q->>'packetHash',p_evidence->>'observationHash');
 insert into public.v4_offchain_order_candidate_events(candidate_id,chain_event_id,request_id,state,action,simulated_observation_hash)
 values(p_candidate,p_chain_event,p_request,next_state,action_name,p_evidence->>'observationHash');
 return public.v4_offchain_read_order_candidate(p_candidate);
end $fn$;
revoke all on function public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz) to service_role;
commit;
