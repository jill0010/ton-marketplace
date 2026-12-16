begin;
-- Candidate P3.5 journal. TESTNET only; immutable audit metadata, never payment authority.
create table public.v4_offchain_chain_hash_claims(
 chain_hash text primary key check(chain_hash ~ '^[0-9a-f]{64}$' and chain_hash<>repeat('0',64)),
 attempt_id uuid not null references public.v4_offchain_payment_attempts(attempt_id) on delete restrict,
 kind text not null check(kind in ('buyer_transaction','admission_transaction','message')),
 unique(attempt_id,kind)
);
create table public.v4_offchain_chain_review_events(
 event_id bigint generated always as identity primary key,
 attempt_id uuid not null references public.v4_offchain_payment_attempts(attempt_id) on delete restrict,
 status text not null check(status in ('review_only','quarantined')),
 reason text not null check(reason ~ '^[a-z_]{1,40}$'),
 evidence jsonb,
 observed_at timestamptz not null default clock_timestamp(),
 check((status='review_only' and jsonb_typeof(evidence)='object' and octet_length(evidence::text)<=8192) or (status='quarantined' and (evidence is null or (jsonb_typeof(evidence)='object' and octet_length(evidence::text)<=8192))))
);
create index v4_offchain_chain_review_latest on public.v4_offchain_chain_review_events(attempt_id,event_id desc);
alter table public.v4_offchain_chain_hash_claims enable row level security;
alter table public.v4_offchain_chain_review_events enable row level security;
revoke all on public.v4_offchain_chain_hash_claims,public.v4_offchain_chain_review_events from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_chain_hash_claims,public.v4_offchain_chain_review_events to service_role;
revoke all on sequence public.v4_offchain_chain_review_events_event_id_seq from public,anon,authenticated,service_role;
grant usage on sequence public.v4_offchain_chain_review_events_event_id_seq to service_role;
-- Private journal projection: service only, never a client authorization.
create function public.v4_offchain_read_chain_review(p_attempt uuid) returns jsonb
language sql stable security invoker set search_path='' as $fn$
 select jsonb_build_object('eventId',event_id::text,'status',status,'evidence',evidence,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false)
 from public.v4_offchain_chain_review_events where attempt_id=p_attempt order by event_id desc limit 1
$fn$;
-- Global serialization deliberately chosen for the small isolated candidate.
-- CAS prevents stale observations from superseding a newer review.
-- The trusted service must run the native verifier; SQL cannot verify TON proofs.
create function public.v4_offchain_append_chain_review(p_attempt uuid,p_previous bigint,p_evidence jsonb,p_reason text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; prev public.v4_offchain_chain_review_events%rowtype; k text; conflict_id uuid; why text; seq bigint;
begin
 perform pg_catalog.pg_advisory_xact_lock(483721,35);
 select * into a from public.v4_offchain_payment_attempts where attempt_id=p_attempt;
 if not found then return null;end if;
 select * into prev from public.v4_offchain_chain_review_events where attempt_id=p_attempt order by event_id desc limit 1;
 if prev.status='quarantined' then return public.v4_offchain_read_chain_review(p_attempt);end if;
 if prev.event_id is distinct from p_previous then return null;end if;
 if p_evidence is null then
  if p_reason is null or p_reason not in ('input','discovery','historical_accounts','historical_proof','head_acquisition','head_authentication','continuity','current_account','freshness','archive','journal_conflict','identity_conflict') then return null;end if;
  why:=p_reason;
 else
  if p_reason is not null or jsonb_typeof(p_evidence)<>'object' or octet_length(p_evidence::text)>8192 then return null;end if;
  select * into j from public.v4_offchain_signing_jobs where review_id=a.review_id;
  if not found or p_evidence->'networkGlobalId' is distinct from '-3'::jsonb or p_evidence->>'reviewId' is distinct from a.review_id::text
    or p_evidence->>'admission' is distinct from j.snapshot->>'admission_address' or p_evidence->>'bodyHash' is distinct from a.body_hash
    or p_evidence->>'quoteHash' is distinct from j.request->>'quoteHash' or p_evidence->>'amountNano' is distinct from ((j.snapshot->>'price_nano')::numeric+200000000)::text
    or p_evidence->>'classification' is distinct from 'authenticated_historical_review_only'
    or p_evidence->'paymentConfirmed' is distinct from 'false'::jsonb or p_evidence->'mayMarkPaid' is distinct from 'false'::jsonb
    or p_evidence->'mayBroadcast' is distinct from 'false'::jsonb or p_evidence->'maySign' is distinct from 'false'::jsonb
    or p_evidence->'mayNotifyDelivery' is distinct from 'false'::jsonb or p_evidence->'refundAuthorized' is distinct from 'false'::jsonb
    or p_evidence->'independentLiveSignerEvidenceVerified' is distinct from 'false'::jsonb then return null;end if;
  foreach k in array array['buyerTransactionHash','admissionTransactionHash','messageHash','postStateHash','historicalEvidenceHash','evidenceHash','archiveHash'] loop
   if coalesce(p_evidence->>k,'') !~ '^[0-9a-f]{64}$' or p_evidence->>k=repeat('0',64) then return null;end if;
  end loop;
  if (select count(distinct h) from unnest(array[p_evidence->>'buyerTransactionHash',p_evidence->>'admissionTransactionHash',p_evidence->>'messageHash']) h)<>3 then return null;end if;
  if coalesce(p_evidence->>'headSeqno','') !~ '^[1-9][0-9]{0,9}$' or coalesce(p_evidence->>'headTime','') !~ '^[1-9][0-9]{9,10}$' then return null;end if;
  seq:=(p_evidence->>'headSeqno')::bigint;
  if seq>4294967295 or coalesce(p_evidence->>'head','') !~ ('^\(-1,8000000000000000,'||seq::text||'\):[0-9A-F]{64}:[0-9A-F]{64}$') then return null;end if;
  if (p_evidence->>'headTime')::bigint not between extract(epoch from clock_timestamp())-125 and extract(epoch from clock_timestamp())+5 then return null;end if;
  if p_evidence->>'previousHead' is distinct from prev.evidence->>'head' then return null;end if;
  if prev.event_id is not null then
   if exists(select 1 from unnest(array['buyerTransactionHash','admissionTransactionHash','messageHash','postStateHash','historicalEvidenceHash','amountNano','fundedAt']) x where p_evidence->>x is distinct from prev.evidence->>x) then why:='identity_conflict';
   elsif seq<(prev.evidence->>'headSeqno')::bigint or (seq=(prev.evidence->>'headSeqno')::bigint and p_evidence->>'head' is distinct from prev.evidence->>'head') then why:='continuity';
   elsif seq=(prev.evidence->>'headSeqno')::bigint then return public.v4_offchain_read_chain_review(p_attempt);
   end if;
  end if;
  if why is null then
   select attempt_id into conflict_id from public.v4_offchain_chain_hash_claims where chain_hash in (p_evidence->>'buyerTransactionHash',p_evidence->>'admissionTransactionHash',p_evidence->>'messageHash') and attempt_id<>p_attempt limit 1;
   if found then
    why:='journal_conflict';
    -- Preserve previous claims and quarantine every conflicting owner.
    insert into public.v4_offchain_chain_review_events(attempt_id,status,reason)
    select distinct c.attempt_id,'quarantined','journal_conflict' from public.v4_offchain_chain_hash_claims c
    where c.chain_hash in (p_evidence->>'buyerTransactionHash',p_evidence->>'admissionTransactionHash',p_evidence->>'messageHash') and c.attempt_id<>p_attempt
      and not exists(select 1 from public.v4_offchain_chain_review_events e where e.attempt_id=c.attempt_id and e.status='quarantined');
   elsif prev.event_id is null then
    insert into public.v4_offchain_chain_hash_claims(chain_hash,attempt_id,kind) values
     (p_evidence->>'buyerTransactionHash',p_attempt,'buyer_transaction'),(p_evidence->>'admissionTransactionHash',p_attempt,'admission_transaction'),(p_evidence->>'messageHash',p_attempt,'message');
   end if;
  end if;
 end if;
 if why is not null then
  insert into public.v4_offchain_chain_review_events(attempt_id,status,reason,evidence) values(p_attempt,'quarantined',why,p_evidence);
 else
  insert into public.v4_offchain_chain_review_events(attempt_id,status,reason,evidence) values(p_attempt,'review_only','authenticated_review',p_evidence);
 end if;
 return public.v4_offchain_read_chain_review(p_attempt);
end $fn$;
revoke all on function public.v4_offchain_read_chain_review(uuid),public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_read_chain_review(uuid),public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text) to service_role;
commit;
