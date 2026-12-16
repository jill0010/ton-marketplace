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
 select * into strict a from public.v4_offchain_payment_attempts;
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
# Every worker races for the same message hash, with distinct tx hashes.
# A later conflicting writer quarantines the first owner as well.
worker(){
 psql_ci -v idx="$1" <<'SQL'
begin;
set local role service_role;
set local statement_timeout='30s';
with a as (select * from public.v4_offchain_payment_attempts order by claimed_at,attempt_id offset :idx limit 1), j as (select s.* from public.v4_offchain_signing_jobs s join a using(review_id))
select public.v4_offchain_append_chain_review(a.attempt_id,null,jsonb_build_object(
 'networkGlobalId',-3,'reviewId',a.review_id,'admission',j.snapshot->>'admission_address','bodyHash',a.body_hash,'quoteHash',j.request->>'quoteHash','amountNano',((j.snapshot->>'price_nano')::numeric+200000000)::text,
 'classification','authenticated_historical_review_only','buyerTransactionHash',lpad(to_hex(:idx+100),64,'0'),'admissionTransactionHash',lpad(to_hex(:idx+200),64,'0'),'messageHash',repeat('3',64),'postStateHash',repeat('4',64),'historicalEvidenceHash',repeat('5',64),'evidenceHash',repeat('6',64),'archiveHash',repeat('7',64),'headSeqno',100,'head','(-1,8000000000000000,100):'||repeat('A',64)||':'||repeat('B',64),'headTime',floor(extract(epoch from clock_timestamp())),'previousHead',null,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false,'maySign',false,'mayNotifyDelivery',false,'refundAuthorized',false,'independentLiveSignerEvidenceVerified',false),null)->>'status' from a cross join j;
commit;
SQL
}
pids=();for k in $(seq 1 8);do worker "$k" >"$tmp/$k" & pids+=("$!");done
rc=0;for p in "${pids[@]}";do wait "$p" || rc=1;done;test "$rc" = 0
test "$(cat "$tmp"/[1-8] | grep -cx review_only)" = 1
test "$(cat "$tmp"/[1-8] | grep -cx quarantined)" = 7
psql_ci <<'SQL'
begin;
set local role service_role;
do $fn$
begin
 if (select count(*) from public.v4_offchain_chain_hash_claims)<>3 or (select count(*) from public.v4_offchain_chain_review_events where status='review_only')<>1 or (select count(distinct attempt_id) from public.v4_offchain_chain_review_events where status='quarantined')<>8 then raise exception 'Replay race escaped quarantine';end if;
 if exists(select 1 from public.v4_offchain_chain_review_events where status='review_only' and evidence->'paymentConfirmed' is distinct from 'false'::jsonb) then raise exception 'Payment authority leaked';end if;
end $fn$;
commit;
SQL
echo "P3.5 eight concurrent fixture intents: single hash owner, all eight quarantined"
