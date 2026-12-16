#!/usr/bin/env bash
# Disposable CI only. Synthetic journal rows, never production data.
set -euo pipefail
db="${1:?disposable container required}"
[[ "$db" == channel-admin-ci-* && "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true ]] || exit 2
psql_ci(){ docker exec -i "$db" psql -h 127.0.0.1 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
# Clone only the isolated fixture's immutable bindings to create eight distinct intents.
psql_ci <<'SQL'
begin;
do $fn$
declare a public.v4_offchain_payment_attempts%rowtype; r public.v4_offchain_eligibility_reviews%rowtype; j public.v4_offchain_signing_jobs%rowtype; i public.v4_offchain_purchase_intents%rowtype; n uuid; rid uuid;
begin
 select * into strict a from public.v4_offchain_payment_attempts x where not exists(select 1 from public.v4_offchain_chain_review_events e where e.attempt_id=x.attempt_id);
 select * into strict r from public.v4_offchain_eligibility_reviews where id=a.review_id;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 select * into strict i from public.v4_offchain_purchase_intents where id=a.intent_id;
 for k in 1..8 loop
  n:=gen_random_uuid();rid:=gen_random_uuid();
  i.id:=n;i.request_id:=gen_random_uuid();i.recipient_code_digest:=null;
  insert into public.v4_offchain_purchase_intents select (i).*;
  r.id:=rid;r.intent_id:=n;r.snapshot:=jsonb_set(r.snapshot,'{intent_id}',to_jsonb(n));
  insert into public.v4_offchain_eligibility_reviews select (r).*;
  j.review_id:=rid;j.request:=jsonb_set(j.request,'{reviewId}',to_jsonb(rid));j.snapshot:=r.snapshot;
  insert into public.v4_offchain_signing_jobs select (j).*;
  insert into public.v4_offchain_payment_attempts(review_id,intent_id,buyer_actor,buyer_id,body_hash,claimed_at) values(rid,n,a.buyer_actor,a.buyer_id,a.body_hash,clock_timestamp());
 end loop;
end $fn$;
commit;
SQL
# Existing chain race has quarantined its eight attempts. Original untouched
# attempt and eight new clones have the same asset but distinct proof hashes.
psql_ci <<'SQL'
begin;
set local role service_role;
do $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; k int:=0; e jsonb; r jsonb;
begin
 for a in select x.* from public.v4_offchain_payment_attempts x where not exists(select 1 from public.v4_offchain_chain_review_events c where c.attempt_id=x.attempt_id) order by x.attempt_id loop
  k:=k+1;select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
  e:=jsonb_build_object('networkGlobalId',-3,'reviewId',a.review_id,'admission',j.snapshot->>'admission_address','bodyHash',a.body_hash,'quoteHash',j.request->>'quoteHash','amountNano',((j.snapshot->>'price_nano')::numeric+200000000)::text,'classification','authenticated_historical_review_only','buyerTransactionHash',lpad(to_hex(1000+k),64,'0'),'admissionTransactionHash',lpad(to_hex(2000+k),64,'0'),'messageHash',lpad(to_hex(3000+k),64,'0'),'postStateHash',repeat('4',64),'historicalEvidenceHash',lpad(to_hex(4000+k),64,'0'),'evidenceHash',lpad(to_hex(5000+k),64,'0'),'archiveHash',repeat('7',64),'headSeqno',100,'head','(-1,8000000000000000,100):'||repeat('A',64)||':'||repeat('B',64),'headTime',floor(extract(epoch from clock_timestamp())),'depth',12,'fundedAt',floor(extract(epoch from clock_timestamp()))-86401,'previousHead',null,'historicalPaymentAuthenticated',true,'latestAdmissionStateVerified',true,'reviewDepthSatisfied',true,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false,'maySign',false,'mayNotifyDelivery',false,'refundAuthorized',false,'independentLiveSignerEvidenceVerified',false);
  r:=public.v4_offchain_append_chain_review(a.attempt_id,null,e,null);if r->>'status' is distinct from 'review_only' then raise exception 'Independent race proof failed';end if;
 end loop;
 if k<>9 then raise exception 'Expected nine independent attempts';end if;
end $fn$;
commit;
SQL
worker(){
 psql_ci -v idx="$1" <<'SQL'
begin;
set local role service_role;
set local statement_timeout='30s';
with c as (select e.* from public.v4_offchain_chain_review_events e where e.status='review_only' and not exists(select 1 from public.v4_offchain_chain_review_events q where q.attempt_id=e.attempt_id and q.status='quarantined') order by e.attempt_id offset :idx limit 1)
select coalesce(public.v4_offchain_create_order_candidate(c.attempt_id,c.event_id,c.evidence->>'archiveHash')->>'candidateId','blocked') from c;
commit;
SQL
}
pids=();for k in $(seq 0 8);do worker "$k" >"$tmp/$k" & pids+=("$!");done
rc=0;for p in "${pids[@]}";do wait "$p" || rc=1;done;test "$rc" = 0
test "$(cat "$tmp"/[0-8] | grep -cx blocked)" = 8
test "$(cat "$tmp"/[0-8] | grep -Ec '^[0-9a-f-]{36}$')" = 1
psql_ci <<'SQL'
begin;
set local role service_role;
do $fn$
begin
 if (select count(*) from public.v4_offchain_order_candidates)<>1 or (select count(*) from public.v4_offchain_order_candidate_events)<>1 then raise exception 'Cross-asset race created duplicate candidate';end if;
 if exists(select 1 from public.v4_offchain_order_candidates where payment_confirmed or real_order_created or not fixture_only) then raise exception 'Real trade authority';end if;
end $fn$;
commit;
SQL
echo "P3.6 nine concurrent attempts for one asset: one isolated candidate, eight blocked"
