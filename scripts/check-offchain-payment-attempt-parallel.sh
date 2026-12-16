#!/usr/bin/env bash
# Disposable CI only; fresh review from P3.3 fixture and independent DB connections.
set -euo pipefail
db="${1:?disposable container required}"
[[ "$db" == channel-admin-ci-* && "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true ]] || exit 2
psql_ci(){ docker exec -i "$db" psql -h 127.0.0.1 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
psql_ci <<'SQL'
begin;
set local role service_role;
do $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; s jsonb; n jsonb; q jsonb; rid uuid;
begin
 if has_function_privilege('anon','public.v4_offchain_claim_payment_attempt(uuid,uuid,text,timestamptz,uuid,jsonb,text)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_read_payment_attempt(uuid,uuid,text,timestamptz,uuid)','EXECUTE') or has_table_privilege('authenticated','public.v4_offchain_payment_attempt_results','SELECT') or has_table_privilege('service_role','public.v4_offchain_payment_attempts','DELETE') or has_table_privilege('service_role','public.v4_offchain_payment_attempt_results','UPDATE') then raise exception 'Attempt permissions leaked';end if;
 select * into strict r from public.v4_offchain_eligibility_reviews where buyer_id='999003301' and snapshot->>'intent_id' is not null limit 1;
 s:=public.v4_offchain_eligibility_snapshot(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,r.intent_id,r.purchase_epoch,r.price_nano);
 n:=public.v4_offchain_issue_eligibility_review(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,s,clock_timestamp());
 rid:=(n->>'review_id')::uuid;
 q:=jsonb_build_object('networkGlobalId',-3,'reviewId',rid,'reviewHash',repeat('1',64),'quoteHash',repeat('d',64),'termsHash',repeat('3',64),'anchorHash',repeat('4',64),'payUntil',floor(extract(epoch from (n->>'expires_at')::timestamptz)));
 if public.v4_offchain_bind_signing_job(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,rid,q) is null then raise exception 'Attempt fixture bind failed';end if;
 if public.v4_offchain_claim_payment_attempt(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,rid,q,repeat('a',64)) is not null then raise exception 'Missing quorum accepted';end if;
 for k in 0..2 loop
  if not public.v4_offchain_claim_signing_job(rid,q,k,repeat('e',64)) then raise exception 'Fixture signer claim failed';end if;
 end loop;
 if has_function_privilege('authenticated','public.v4_offchain_read_payment_fixture(uuid,uuid,text,timestamptz,uuid)','EXECUTE') or has_table_privilege('authenticated','public.v4_offchain_payment_fixture_artifacts','INSERT') or has_table_privilege('service_role','public.v4_offchain_payment_fixture_artifacts','UPDATE') then raise exception 'Fixture artifact permissions leaked';end if;
 if public.v4_offchain_read_payment_fixture(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,rid) is not null then raise exception 'Missing artifact accepted';end if;
 if not public.v4_offchain_provision_payment_fixture(rid,q,jsonb_build_object('fixtureOnly',true,'bodyHash',repeat('a',64),'evidenceHashes',jsonb_build_array(repeat('e',64),repeat('e',64),repeat('e',64)))) then raise exception 'Fixture provision failed';end if;
 if public.v4_offchain_read_payment_fixture(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,rid)->'artifact'->'fixtureOnly' is distinct from 'true'::jsonb then raise exception 'Fixture read failed';end if;
 if public.v4_offchain_read_payment_fixture(r.buyer_actor,gen_random_uuid(),r.buyer_id,r.buyer_verified_at,rid) is not null then raise exception 'Foreign fixture read';end if;
 if public.v4_offchain_claim_verified_payment_fixture(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,rid,q,repeat('a',64)) is not null then raise exception 'Missing proof accepted';end if;
 if not public.v4_offchain_issue_test_wallet_challenge(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,'offchain-test-v1:'||repeat('f',64)) then raise exception 'Challenge issue failed';end if;
 if public.v4_offchain_consume_test_wallet_challenge(r.buyer_actor,gen_random_uuid(),r.buyer_id,r.buyer_verified_at,'offchain-test-v1:'||repeat('f',64),r.snapshot->>'buyer_wallet',floor(extract(epoch from clock_timestamp()))::bigint) then raise exception 'Foreign proof accepted';end if;
 if not public.v4_offchain_consume_test_wallet_challenge(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,'offchain-test-v1:'||repeat('f',64),r.snapshot->>'buyer_wallet',floor(extract(epoch from clock_timestamp()))::bigint) then raise exception 'Proof consume failed';end if;
 if public.v4_offchain_consume_test_wallet_challenge(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,'offchain-test-v1:'||repeat('f',64),r.snapshot->>'buyer_wallet',floor(extract(epoch from clock_timestamp()))::bigint) then raise exception 'Proof replay accepted';end if;
 if public.v4_offchain_claim_verified_payment_fixture(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,rid,q,repeat('b',64)) is not null then raise exception 'Wrong stored body hash accepted';end if;
 if public.v4_offchain_claim_payment_attempt(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,rid,q||'{"networkGlobalId":-239}'::jsonb,repeat('a',64)) is not null then raise exception 'Tampered job accepted';end if;
end $fn$;
commit;
SQL
worker(){
 psql_ci <<'SQL'
begin;
set local role service_role;
set local statement_timeout='15s';
select public.v4_offchain_claim_verified_payment_fixture(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,r.id,j.request,repeat('a',64)) is not null from public.v4_offchain_eligibility_reviews r join public.v4_offchain_signing_jobs j on j.review_id=r.id where j.request->>'quoteHash'=repeat('d',64);
select pg_sleep(1);
commit;
SQL
}
worker >"$tmp/a" & a=$!
worker >"$tmp/b" & b=$!
rc=0;wait "$a" || rc=1;wait "$b" || rc=1;test "$rc" = 0
test "$(cat "$tmp/a" "$tmp/b" | grep -cx t)" = 1
test "$(cat "$tmp/a" "$tmp/b" | grep -cx f)" = 1
psql_ci <<'SQL'
begin;
set local role service_role;
do $fn$
declare a public.v4_offchain_payment_attempts%rowtype; r public.v4_offchain_eligibility_reviews%rowtype; j jsonb;
begin
 select * into strict a from public.v4_offchain_payment_attempts;
 select * into strict r from public.v4_offchain_eligibility_reviews where id=a.review_id;
 j:=public.v4_offchain_read_payment_attempt(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,a.intent_id);
 if j->>'state' is distinct from 'outcome_unknown' or j->>'may_retry' is distinct from 'false' or j->>'result_recorded' is distinct from 'false' then raise exception 'Crash recovery unsafe';end if;
 if public.v4_offchain_read_payment_attempt(gen_random_uuid(),r.buyer_session,r.buyer_id,r.buyer_verified_at,a.intent_id) is not null then raise exception 'Foreign read';end if;
 if public.v4_offchain_record_payment_attempt(r.buyer_actor,gen_random_uuid(),r.buyer_id,r.buyer_verified_at,a.attempt_id,'wallet_response','AAAA') then raise exception 'Foreign result';end if;
 if not public.v4_offchain_record_payment_attempt(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,a.attempt_id,'wallet_response','AAAA') then raise exception 'Result write failed';end if;
 if not public.v4_offchain_record_payment_attempt(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,a.attempt_id,'wallet_response','AAAA') then raise exception 'Identical result not idempotent';end if;
 if public.v4_offchain_record_payment_attempt(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,a.attempt_id,'wallet_rejected',null) then raise exception 'Result overwritten';end if;
 j:=public.v4_offchain_read_payment_attempt(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,a.intent_id);
 if j->>'state' is distinct from 'wallet_response' or j->>'payment_confirmed' is distinct from 'false' or j->>'may_broadcast' is distinct from 'false' or j ? 'wallet_boc' then raise exception 'Unsafe result';end if;
 if has_function_privilege('authenticated','public.v4_offchain_list_payment_attempts(uuid,uuid,text,timestamptz,text)','EXECUTE') then raise exception 'Recovery role leak';end if;
 j:=public.v4_offchain_list_payment_attempts(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,r.snapshot->>'chat_id');
 if jsonb_array_length(j) is distinct from 1 or j->0->>'attempt_id' is distinct from a.attempt_id::text or j->0 ? 'wallet_boc' then raise exception 'Listing recovery mismatch';end if;
 if public.v4_offchain_list_payment_attempts(r.buyer_actor,gen_random_uuid(),r.buyer_id,r.buyer_verified_at,r.snapshot->>'chat_id') is not null then raise exception 'Recovery session leak';end if;
 if public.v4_offchain_list_payment_attempts(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,'-99999') is distinct from '[]'::jsonb then raise exception 'Foreign listing leak';end if;
 if exists(select 1 from public.v4_offchain_orders where chat_id=r.snapshot->>'chat_id') or exists(select 1 from public.v4_offchain_delivery where chat_id=r.snapshot->>'chat_id') then raise exception 'Attempt created trade';end if;
end $fn$;
commit;
SQL
echo "P3.4 independent transactions: one durable attempt, immutable nonpayable outcome"
