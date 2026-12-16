-- Disposable synthetic evidence only. Signature verification is tested separately.
begin;
set local role service_role;
do $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; e jsonb; r jsonb; cid uuid; chain_id bigint; event_id bigint; head text; p jsonb; q jsonb; ev jsonb; req uuid:=gen_random_uuid(); rr public.v4_offchain_eligibility_reviews%rowtype; ts bigint;
begin
 if has_function_privilege('service_role','public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz)','EXECUTE') or has_table_privilege('service_role','public.v4_offchain_candidate_delivery_evidence','UPDATE') then raise exception 'Candidate evidence permissions leaked';end if;
 select * into strict a from public.v4_offchain_payment_attempts;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 select * into strict rr from public.v4_offchain_eligibility_reviews where id=a.review_id;
 head:='(-1,8000000000000000,100):'||repeat('A',64)||':'||repeat('B',64);
 e:=jsonb_build_object('networkGlobalId',-3,'reviewId',a.review_id,'admission',j.snapshot->>'admission_address','bodyHash',a.body_hash,'quoteHash',j.request->>'quoteHash','amountNano',((j.snapshot->>'price_nano')::numeric+200000000)::text,'classification','authenticated_historical_review_only','buyerTransactionHash',repeat('1',64),'admissionTransactionHash',repeat('2',64),'messageHash',repeat('3',64),'postStateHash',repeat('4',64),'historicalEvidenceHash',repeat('5',64),'evidenceHash',repeat('6',64),'archiveHash',repeat('7',64),'headSeqno',100,'head',head,'headTime',floor(extract(epoch from clock_timestamp())),'depth',12,'fundedAt',floor(extract(epoch from clock_timestamp()))-86401,'previousHead',null,'historicalPaymentAuthenticated',true,'latestAdmissionStateVerified',true,'reviewDepthSatisfied',true,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false,'maySign',false,'mayNotifyDelivery',false,'refundAuthorized',false,'independentLiveSignerEvidenceVerified',false);
 r:=public.v4_offchain_append_chain_review(a.attempt_id,null,e,null);chain_id:=(r->>'eventId')::bigint;
 if r->>'status' is distinct from 'review_only' then raise exception 'Chain fixture failed';end if;

 r:=public.v4_offchain_create_order_candidate(a.attempt_id,chain_id,repeat('7',64));cid:=(r->>'candidateId')::uuid;event_id:=(r->>'eventId')::bigint;
 if cid is null then raise exception 'Candidate setup failed';end if;
 ts:=floor(extract(epoch from clock_timestamp()));
 p:=jsonb_build_object('sourceId','observer_a','botId','991001','publicKey',repeat('a',64),'observationId',gen_random_uuid(),'observedAt',ts,'sellerStatus','creator','recipientStatus','member','outcome','seller_owner','packetHash',repeat('b',64),'signature',repeat('a',128));
 q:=p||jsonb_build_object('sourceId','observer_b','botId','991002','publicKey',repeat('c',64),'observationId',gen_random_uuid(),'packetHash',repeat('d',64));
 ev:=jsonb_build_object('candidateId',cid,'attemptId',a.attempt_id,'reviewId',a.review_id,'previousEventId',event_id::text,'chainEventId',chain_id::text,'archiveHash',repeat('7',64),'chatId',j.snapshot->>'chat_id','chatType',j.snapshot->>'chat_type','username',j.snapshot->>'username','sellerId',j.snapshot->>'seller_id','recipientId',j.snapshot->>'recipient_id','fixtureOnly',true,'networkGlobalId',-3,'independentLiveOwnershipVerified',false,'observedOutcome','seller_owner','observers',jsonb_build_array(p,q),'observationHash',repeat('e',64),'paymentConfirmed',false,'realOrderCreated',false,'mayNotifyDelivery',false,'mayBroadcast',false,'refundAuthorized',false);
 if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'observe_ownership',ev||jsonb_build_object('observers',jsonb_build_array(p,p)),null,null,null,null) is not null then raise exception 'Duplicate observer accepted';end if;
 if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'request_cancel',ev,gen_random_uuid(),rr.buyer_session,a.buyer_id,rr.buyer_verified_at) is not null then raise exception 'Foreign cancellation accepted';end if;
 r:=public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'request_cancel',ev,a.buyer_actor,rr.buyer_session,a.buyer_id,rr.buyer_verified_at);
 if r->>'state' is distinct from 'cancel_review' or r->'refundAuthorized' is distinct from 'false'::jsonb then raise exception 'Bound cancellation rejected';end if;
 if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'request_cancel',ev,a.buyer_actor,rr.buyer_session,a.buyer_id,rr.buyer_verified_at)->>'eventId' is distinct from r->>'eventId' then raise exception 'Cancellation idempotency failed';end if;
 if (select count(*) from public.v4_offchain_candidate_observer_claims)<>2 or (select count(*) from public.v4_offchain_candidate_delivery_evidence)<>1 then raise exception 'Evidence not atomic';end if;
 if public.v4_offchain_review_candidate_delivery(cid,(r->>'eventId')::bigint,chain_id,repeat('7',64),gen_random_uuid(),'observe_ownership',ev||jsonb_build_object('previousEventId',r->>'eventId'),null,null,null,null) is not null then raise exception 'Observation replay accepted';end if;
 event_id:=(r->>'eventId')::bigint;
 p:=p||jsonb_build_object('observationId',gen_random_uuid(),'packetHash',repeat('1',64),'sellerStatus','member','recipientStatus','creator','outcome','recipient_owner');
 q:=q||jsonb_build_object('observationId',gen_random_uuid(),'packetHash',repeat('2',64),'sellerStatus','member','recipientStatus','creator','outcome','recipient_owner');
 ev:=ev||jsonb_build_object('previousEventId',event_id::text,'observers',jsonb_build_array(p,q),'observationHash',repeat('f',64),'observedOutcome','recipient_owner');
 r:=public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),gen_random_uuid(),'observe_ownership',ev,null,null,null,null);
 if r->>'state' is distinct from 'disputed' or r->'realOrderCreated' is distinct from 'false'::jsonb then raise exception 'Post-cancel transfer not disputed';end if;
end $fn$;
rollback;
