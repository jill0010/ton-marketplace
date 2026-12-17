#!/usr/bin/env bash
# Disposable CI only. Synthetic journal rows, never production data.
set -euo pipefail
db="${1:?disposable container required}"
[[ "$db" == channel-admin-ci-* && "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true ]] || exit 2
psql_ci(){ docker exec -i "$db" psql -h 127.0.0.1 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
# Runs after the prior asset-race test. Clone the winning fixture into
# twelve distinct synthetic channels, all for the same verified buyer.
psql_ci <<'SQL'
begin;
do $fn$
declare o public.v4_offchain_order_candidates%rowtype; a public.v4_offchain_payment_attempts%rowtype; r public.v4_offchain_eligibility_reviews%rowtype; j public.v4_offchain_signing_jobs%rowtype; i public.v4_offchain_purchase_intents%rowtype; ch public.v4_offchain_channels%rowtype; n uuid; rid uuid; aid uuid; e jsonb; v jsonb; chat text; addr text; seq bigint; k int;
begin
 select * into strict o from public.v4_offchain_order_candidates;
 select * into strict a from public.v4_offchain_payment_attempts where attempt_id=o.attempt_id;
 select * into strict r from public.v4_offchain_eligibility_reviews where id=a.review_id;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 select * into strict i from public.v4_offchain_purchase_intents where id=a.intent_id;
 select * into strict ch from public.v4_offchain_channels where chat_id=i.chat_id;
 for k in 1..12 loop
  n:=gen_random_uuid();rid:=gen_random_uuid();chat:=('-100880000000'||lpad(k::text,2,'0'));addr:='0:'||lpad(to_hex(8000+k),64,'0');
  ch.chat_id:=chat;ch.username:='cancel_fixture_'||k;ch.state:='draft';ch.purchase_epoch:=gen_random_uuid();ch.revision:=gen_random_uuid();
  insert into public.v4_offchain_channels select (ch).*;
  i.id:=n;i.request_id:=gen_random_uuid();i.recipient_code_digest:=null;i.chat_id:=chat;i.username:=ch.username;i.purchase_epoch:=ch.purchase_epoch;
  insert into public.v4_offchain_purchase_intents select (i).*;
  r.id:=rid;r.intent_id:=n;r.purchase_epoch:=i.purchase_epoch;r.snapshot:=r.snapshot||jsonb_build_object('intent_id',n,'chat_id',chat,'username',ch.username,'purchase_epoch',i.purchase_epoch,'asset_commitment',lpad(to_hex(9000+k),64,'0'),'admission_address',addr);
  insert into public.v4_offchain_eligibility_reviews select (r).*;
  j.review_id:=rid;j.request:=jsonb_set(j.request,'{reviewId}',to_jsonb(rid));j.snapshot:=r.snapshot;
  insert into public.v4_offchain_signing_jobs select (j).*;
  insert into public.v4_offchain_payment_attempts(review_id,intent_id,buyer_actor,buyer_id,body_hash,claimed_at) values(rid,n,a.buyer_actor,a.buyer_id,a.body_hash,clock_timestamp()) returning attempt_id into aid;
  e:=jsonb_build_object('networkGlobalId',-3,'reviewId',rid,'admission',addr,'bodyHash',a.body_hash,'quoteHash',j.request->>'quoteHash','amountNano',((j.snapshot->>'price_nano')::numeric+200000000)::text,'classification','authenticated_historical_review_only','buyerTransactionHash',lpad(to_hex(11000+k),64,'0'),'admissionTransactionHash',lpad(to_hex(12000+k),64,'0'),'messageHash',lpad(to_hex(13000+k),64,'0'),'postStateHash',repeat('4',64),'historicalEvidenceHash',lpad(to_hex(14000+k),64,'0'),'evidenceHash',lpad(to_hex(15000+k),64,'0'),'archiveHash',repeat('7',64),'headSeqno',100,'head','(-1,8000000000000000,100):'||repeat('A',64)||':'||repeat('B',64),'headTime',floor(extract(epoch from clock_timestamp())),'depth',12,'fundedAt',floor(extract(epoch from clock_timestamp()))-86401,'previousHead',null,'historicalPaymentAuthenticated',true,'latestAdmissionStateVerified',true,'reviewDepthSatisfied',true,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false,'maySign',false,'mayNotifyDelivery',false,'refundAuthorized',false,'independentLiveSignerEvidenceVerified',false);
  v:=public.v4_offchain_append_chain_review(aid,null,e,null);seq:=(v->>'eventId')::bigint;
  v:=public.v4_offchain_create_order_candidate(aid,seq,repeat('7',64));
  if v->>'state' is distinct from 'awaiting_delivery_simulation' then raise exception 'Cancellation race fixture not created';end if;
 end loop;
end $fn$;
commit;
SQL
worker(){
 psql_ci -v idx="$1" <<'SQL'
begin;
set local role service_role;
set local statement_timeout='30s';
with o as (select * from public.v4_offchain_order_candidates where chat_id like '-100880000000%' order by chat_id offset :idx limit 1),
 a as (select x.* from public.v4_offchain_payment_attempts x join o using(attempt_id)),
 j as (select x.* from public.v4_offchain_signing_jobs x join o using(review_id)),
 rr as (select x.* from public.v4_offchain_eligibility_reviews x join o on x.id=o.review_id),
 s as (select x.* from public.v4_offchain_order_candidate_events x join o using(candidate_id)),
 p as (select jsonb_build_object('sourceId','observer_a','botId','991001','publicKey',repeat('a',64),'observationId',gen_random_uuid(),'observedAt',floor(extract(epoch from clock_timestamp())),'sellerStatus','creator','recipientStatus','member','outcome','seller_owner','packetHash',lpad(to_hex(16000+:idx),64,'0'),'signature',repeat('a',128)) v),
 q as (select p.v||jsonb_build_object('sourceId','observer_b','botId','991002','publicKey',repeat('c',64),'observationId',gen_random_uuid(),'packetHash',lpad(to_hex(17000+:idx),64,'0')) v from p)
select coalesce(public.v4_offchain_review_candidate_delivery(o.candidate_id,s.event_id,o.chain_event_id,repeat('7',64),gen_random_uuid(),'request_cancel',
 jsonb_build_object('candidateId',o.candidate_id,'attemptId',o.attempt_id,'reviewId',o.review_id,'previousEventId',s.event_id::text,'chainEventId',o.chain_event_id::text,'archiveHash',repeat('7',64),'chatId',o.chat_id,'chatType',j.snapshot->>'chat_type','username',j.snapshot->>'username','sellerId',j.snapshot->>'seller_id','recipientId',j.snapshot->>'recipient_id','fixtureOnly',true,'networkGlobalId',-3,'independentLiveOwnershipVerified',false,'observedOutcome','seller_owner','observers',jsonb_build_array(p.v,q.v),'observationHash',lpad(to_hex(18000+:idx),64,'0'),'paymentConfirmed',false,'realOrderCreated',false,'mayNotifyDelivery',false,'mayBroadcast',false,'refundAuthorized',false),
 a.buyer_actor,rr.buyer_session,a.buyer_id,rr.buyer_verified_at)->>'state','blocked') from o,a,j,rr,s,p,q;
commit;
SQL
}
pids=();for k in $(seq 0 11);do worker "$k" >"$tmp/$k" & pids+=("$!");done
rc=0;for p in "${pids[@]}";do wait "$p" || rc=1;done;test "$rc" = 0
test "$(cat "$tmp"/[0-9]* | grep -cx cancel_review)" = 10
test "$(cat "$tmp"/[0-9]* | grep -cx blocked)" = 2
psql_ci <<'SQL'
begin;
set local role service_role;
do $fn$
begin
 if (select count(*) from public.v4_offchain_candidate_delivery_evidence where action='request_cancel')<>10 or (select count(*) from public.v4_offchain_candidate_observer_claims)<>20 or (select count(*) from public.v4_offchain_order_candidate_events where state='cancel_review')<>10 then raise exception 'Cancellation limit race failed';end if;
 if exists(select 1 from public.v4_offchain_order_candidates where payment_confirmed or real_order_created or not fixture_only) then raise exception 'Real trade authority';end if;
end $fn$;
commit;
SQL
echo "P3.6 twelve concurrent cancellations for one buyer: ten reviews, two blocked"
