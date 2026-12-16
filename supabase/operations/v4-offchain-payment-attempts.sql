begin;
-- Dormant P3.4 fixture journal. No payment permission, client RPC or production install.
create table public.v4_offchain_payment_attempts(
 attempt_id uuid primary key default gen_random_uuid(),
 review_id uuid not null unique references public.v4_offchain_signing_jobs(review_id) on delete restrict,
 intent_id uuid not null unique references public.v4_offchain_purchase_intents(id) on delete restrict,
 buyer_actor uuid not null, buyer_id text not null,
 body_hash text not null check(body_hash ~ '^[0-9a-f]{64}$' and body_hash<>repeat('0',64)),
 claimed_at timestamptz not null
);
create table public.v4_offchain_payment_attempt_results(
 attempt_id uuid primary key references public.v4_offchain_payment_attempts(attempt_id) on delete restrict,
 outcome text not null check(outcome in ('wallet_response','wallet_rejected','outcome_unknown')),
 wallet_boc text,
 recorded_at timestamptz not null default clock_timestamp(),
 check((outcome='wallet_response' and wallet_boc is not null and length(wallet_boc) between 1 and 16384 and wallet_boc ~ '^[A-Za-z0-9+/]+={0,2}$') or (outcome<>'wallet_response' and wallet_boc is null))
);
alter table public.v4_offchain_payment_attempts enable row level security;
alter table public.v4_offchain_payment_attempt_results enable row level security;
revoke all on public.v4_offchain_payment_attempts,public.v4_offchain_payment_attempt_results from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_payment_attempts,public.v4_offchain_payment_attempt_results to service_role;

-- Only the trusted fixture service may call this after independently checking the full
-- P3.3 signed body. The hash and claims alone are NOT cryptographic verification.
create function public.v4_offchain_claim_payment_attempt(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid,p_request jsonb,p_body_hash text
) returns uuid language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; j public.v4_offchain_signing_jobs%rowtype; s jsonb; aid uuid; ts timestamptz;
begin
 if p_body_hash is null or p_body_hash !~ '^[0-9a-f]{64}$' or p_body_hash=repeat('0',64) then return null;end if;
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found or r.consumed_at is null then return null;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=p_review;
 if not found or j.request is distinct from p_request or j.request->'networkGlobalId' is distinct from '-3'::jsonb or j.consumed_at is distinct from r.consumed_at or j.snapshot is distinct from r.snapshot or j.expires_at<=clock_timestamp() then return null;end if;
 if (select count(*) from public.v4_offchain_signer_claims where review_id=p_review)<>3 then return null;end if;
 s:=public.v4_offchain_eligibility_snapshot(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano);
 if s is null or s is distinct from j.snapshot then return null;end if;
 ts:=clock_timestamp();if ts>=j.expires_at then return null;end if;
 insert into public.v4_offchain_payment_attempts(review_id,intent_id,buyer_actor,buyer_id,body_hash,claimed_at)
 values(p_review,r.intent_id,p_actor,p_id,p_body_hash,ts) on conflict do nothing returning attempt_id into aid;
 return aid;
end $fn$;

-- Terminal observations are append-only. No result can authorize a retry or establish payment.
create function public.v4_offchain_record_payment_attempt(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_attempt uuid,p_outcome text,p_boc text
) returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
begin
 if not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 if p_outcome is null or p_outcome not in ('wallet_response','wallet_rejected','outcome_unknown') then return false;end if;
 if p_outcome='wallet_response' then
  if p_boc is null or length(p_boc) not between 1 and 16384 or p_boc !~ '^[A-Za-z0-9+/]+={0,2}$' then return false;end if;
 elsif p_boc is not null then return false;end if;
 insert into public.v4_offchain_payment_attempt_results(attempt_id,outcome,wallet_boc)
 select attempt_id,p_outcome,p_boc from public.v4_offchain_payment_attempts where attempt_id=p_attempt and buyer_actor=p_actor and buyer_id=p_id
 on conflict do nothing;
 if found then return true;end if;
 -- Idempotent exact evidence only; conflicting results are rejected.
 return exists(select 1 from public.v4_offchain_payment_attempt_results e join public.v4_offchain_payment_attempts a using(attempt_id)
 where a.attempt_id=p_attempt and a.buyer_actor=p_actor and a.buyer_id=p_id and e.outcome=p_outcome and e.wallet_boc is not distinct from p_boc);
end $fn$;

-- Recovery is read-only, supports a fresh authenticated session of the same actor.
-- A missing outcome is uncertain, even when the original quote has expired.
create function public.v4_offchain_read_payment_attempt(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return null;end if;
 select jsonb_build_object('attempt_id',a.attempt_id,'review_id',a.review_id,'intent_id',a.intent_id,'state',coalesce(e.outcome,'outcome_unknown'),'result_recorded',e.attempt_id is not null,'payment_confirmed',false,'payment_enabled',false,'may_retry',false,'may_broadcast',false)
 into result from public.v4_offchain_payment_attempts a left join public.v4_offchain_payment_attempt_results e using(attempt_id)
 where a.intent_id=p_intent and a.buyer_actor=p_actor and a.buyer_id=p_id;
 return result;
end $fn$;
revoke all on function public.v4_offchain_claim_payment_attempt(uuid,uuid,text,timestamptz,uuid,jsonb,text),public.v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text),public.v4_offchain_read_payment_attempt(uuid,uuid,text,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_claim_payment_attempt(uuid,uuid,text,timestamptz,uuid,jsonb,text),public.v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text),public.v4_offchain_read_payment_attempt(uuid,uuid,text,timestamptz,uuid) to service_role;
-- Listing-scoped recovery, without relying on browser storage or an untrusted actor.
create function public.v4_offchain_list_payment_attempts(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,18}$' or not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return null;end if;
 select coalesce(jsonb_agg(q.item order by q.claimed_at desc,q.attempt_id),'[]'::jsonb) into result from (
  select a.claimed_at,a.attempt_id,jsonb_build_object('attempt_id',a.attempt_id,'intent_id',a.intent_id,'state',coalesce(e.outcome,'outcome_unknown'),'result_recorded',e.attempt_id is not null,'payment_confirmed',false,'payment_enabled',false,'may_retry',false,'may_broadcast',false) item
  from public.v4_offchain_payment_attempts a join public.v4_offchain_purchase_intents i on i.id=a.intent_id
  left join public.v4_offchain_payment_attempt_results e using(attempt_id)
  where a.buyer_actor=p_actor and a.buyer_id=p_id and i.buyer_actor=p_actor and i.buyer_telegram_id=p_id and i.chat_id=p_chat
  order by a.claimed_at desc,a.attempt_id limit 21
 ) q;
 return result;
end $fn$;
revoke all on function public.v4_offchain_list_payment_attempts(uuid,uuid,text,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_list_payment_attempts(uuid,uuid,text,timestamptz,text) to service_role;
-- Fixture artifact inbox: trusted service only; no browser writes, no signer keys.
create table public.v4_offchain_payment_fixture_artifacts(
 review_id uuid primary key references public.v4_offchain_signing_jobs(review_id) on delete restrict,
 artifact jsonb not null check(jsonb_typeof(artifact)='object' and octet_length(artifact::text)<=65536),
 created_at timestamptz not null default clock_timestamp()
);
alter table public.v4_offchain_payment_fixture_artifacts enable row level security;
revoke all on public.v4_offchain_payment_fixture_artifacts from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_payment_fixture_artifacts to service_role;
-- Private material is returned only to the trusted service and never to the client.
create function public.v4_offchain_read_payment_fixture(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; j public.v4_offchain_signing_jobs%rowtype; a jsonb; s jsonb;
begin
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found or r.consumed_at is null then return null;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=p_review;
 if not found or j.request->'networkGlobalId' is distinct from '-3'::jsonb or j.expires_at<=clock_timestamp() or j.consumed_at is distinct from r.consumed_at or j.snapshot is distinct from r.snapshot then return null;end if;
 if (select count(*) from public.v4_offchain_signer_claims where review_id=p_review)<>3 then return null;end if;
 s:=public.v4_offchain_eligibility_snapshot(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano);
 if s is null or s is distinct from j.snapshot then return null;end if;
 select artifact into a from public.v4_offchain_payment_fixture_artifacts where review_id=p_review;
 if not found or j.expires_at<=clock_timestamp() then return null;end if;
 if a->'evidenceHashes' is distinct from (select jsonb_agg(evidence_hash order by signer_index) from public.v4_offchain_signer_claims where review_id=p_review) then return null;end if;
 return jsonb_build_object('request',j.request,'snapshot',j.snapshot,'artifact',a);
end $fn$;
revoke all on function public.v4_offchain_read_payment_fixture(uuid,uuid,text,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_read_payment_fixture(uuid,uuid,text,timestamptz,uuid) to service_role;
-- Isolated proof namespace: never update the existing mainnet wallet identity.
create table public.v4_offchain_test_wallet_challenges(
 payload text primary key check(payload ~ '^offchain-test-v1:[0-9a-f]{64}$'),
 buyer_actor uuid not null,buyer_session uuid not null,buyer_id text not null,buyer_verified_at timestamptz not null,
 issued_at timestamptz not null,expires_at timestamptz not null,check(expires_at=issued_at+interval '2 minutes')
);
create table public.v4_offchain_test_wallet_proofs(
 payload text primary key references public.v4_offchain_test_wallet_challenges(payload) on delete restrict,
 wallet text not null check(wallet ~ '^0:[0-9a-f]{64}$'),
 verified_at timestamptz not null,expires_at timestamptz not null,check(expires_at=verified_at+interval '5 minutes')
);
alter table public.v4_offchain_test_wallet_challenges enable row level security;
alter table public.v4_offchain_test_wallet_proofs enable row level security;
revoke all on public.v4_offchain_test_wallet_challenges,public.v4_offchain_test_wallet_proofs from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_test_wallet_challenges,public.v4_offchain_test_wallet_proofs to service_role;
create function public.v4_offchain_issue_test_wallet_challenge(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare ts timestamptz:=clock_timestamp();
begin
 if p_payload is null or p_payload !~ '^offchain-test-v1:[0-9a-f]{64}$' or not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 insert into public.v4_offchain_test_wallet_challenges values(p_payload,p_actor,p_session,p_id,p_verified_at,ts,ts+interval '2 minutes') on conflict do nothing;
 return found;
end $fn$;
-- Called only after cryptographic verification by the service. Unique payload consumes once.
create function public.v4_offchain_consume_test_wallet_challenge(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text,p_wallet text,p_timestamp bigint)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare ts timestamptz:=clock_timestamp();
begin
 if p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' or p_wallet='0:'||repeat('0',64) or p_timestamp is null or not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 insert into public.v4_offchain_test_wallet_proofs(payload,wallet,verified_at,expires_at)
 select c.payload,p_wallet,ts,ts+interval '5 minutes' from public.v4_offchain_test_wallet_challenges c
 where c.payload=p_payload and c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at and c.expires_at>ts
 and p_timestamp between floor(extract(epoch from c.issued_at))-5 and floor(extract(epoch from ts))+5
 on conflict do nothing;
 return found;
end $fn$;
-- Fixture claim requires proof for the exact reviewed payer, not a global wallet status.
create function public.v4_offchain_claim_verified_payment_fixture(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid,p_request jsonb,p_body_hash text)
returns uuid language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype;
begin
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found then return null;end if;
 if not exists(select 1 from public.v4_offchain_payment_fixture_artifacts a where a.review_id=p_review and a.artifact->>'bodyHash'=p_body_hash and a.artifact->'evidenceHashes'=(select jsonb_agg(evidence_hash order by signer_index) from public.v4_offchain_signer_claims where review_id=p_review)) then return null;end if;
 if not exists(select 1 from public.v4_offchain_test_wallet_proofs p join public.v4_offchain_test_wallet_challenges c using(payload)
 where c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at and p.wallet=r.snapshot->>'buyer_wallet' and p.expires_at>=r.expires_at and p.expires_at>clock_timestamp()) then return null;end if;
 return public.v4_offchain_claim_payment_attempt(p_actor,p_session,p_id,p_verified_at,p_review,p_request,p_body_hash);
end $fn$;
revoke all on function public.v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text),public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint),public.v4_offchain_claim_verified_payment_fixture(uuid,uuid,text,timestamptz,uuid,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text),public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint),public.v4_offchain_claim_verified_payment_fixture(uuid,uuid,text,timestamptz,uuid,jsonb,text) to service_role;
-- Provision only a complete fixture artifact with the exact persisted signer audit digests.
create function public.v4_offchain_provision_payment_fixture(p_review uuid,p_request jsonb,p_artifact jsonb)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare j public.v4_offchain_signing_jobs%rowtype; digests jsonb;
begin
 if p_artifact is null or jsonb_typeof(p_artifact)<>'object' or octet_length(p_artifact::text)>65536 or p_artifact->'fixtureOnly' is distinct from 'true'::jsonb then return false;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=p_review;
 if not found or j.request is distinct from p_request or j.expires_at<=clock_timestamp() then return false;end if;
 select jsonb_agg(evidence_hash order by signer_index) into digests from public.v4_offchain_signer_claims where review_id=p_review;
 if jsonb_array_length(digests) is distinct from 3 or p_artifact->'evidenceHashes' is distinct from digests then return false;end if;
 insert into public.v4_offchain_payment_fixture_artifacts(review_id,artifact) values(p_review,p_artifact) on conflict do nothing;
 return found;
end $fn$;
revoke all on function public.v4_offchain_provision_payment_fixture(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_provision_payment_fixture(uuid,jsonb,jsonb) to service_role;
commit;
