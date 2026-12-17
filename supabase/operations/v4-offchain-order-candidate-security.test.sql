-- Catalog audit and actual unauthorized read/call probes, isolated database only.
begin;
do $fn$
declare t text; f text; r text; p text;
begin
 foreach t in array array['public.v4_offchain_signing_jobs','public.v4_offchain_signer_claims','public.v4_offchain_payment_attempts','public.v4_offchain_payment_attempt_results','public.v4_offchain_payment_fixture_artifacts','public.v4_offchain_test_wallet_challenges','public.v4_offchain_test_wallet_proofs','public.v4_offchain_chain_hash_claims','public.v4_offchain_chain_review_events','public.v4_offchain_order_candidates','public.v4_offchain_order_candidate_events','public.v4_offchain_candidate_delivery_evidence','public.v4_offchain_candidate_observer_claims','public.v4_offchain_candidate_notices','public.v4_offchain_candidate_notice_results'] loop
  if not coalesce((select relrowsecurity from pg_catalog.pg_class where oid=pg_catalog.to_regclass(t)),false) then raise exception 'Missing RLS: %',t;end if;
  foreach r in array array['anon','authenticated'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if pg_catalog.has_table_privilege(r,t,p) then raise exception 'Public candidate table grant: % % %',r,t,p;end if;
   end loop;
  end loop;
  foreach p in array array['UPDATE','DELETE','TRUNCATE','TRIGGER'] loop
   if pg_catalog.has_table_privilege('service_role',t,p) then raise exception 'Mutable candidate ledger: % %',t,p;end if;
  end loop;
 end loop;
 foreach f in array array['public.v4_offchain_bind_signing_job(uuid,uuid,text,timestamptz,uuid,jsonb)','public.v4_offchain_claim_signing_job(uuid,jsonb,integer,text)','public.v4_offchain_claim_payment_attempt(uuid,uuid,text,timestamptz,uuid,jsonb,text)','public.v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text)','public.v4_offchain_read_payment_attempt(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_list_payment_attempts(uuid,uuid,text,timestamptz,text)','public.v4_offchain_read_payment_fixture(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text)','public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)','public.v4_offchain_claim_verified_payment_fixture(uuid,uuid,text,timestamptz,uuid,jsonb,text)','public.v4_offchain_provision_payment_fixture(uuid,jsonb,jsonb)','public.v4_offchain_read_chain_review(uuid)','public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text)','public.v4_offchain_candidate_chain_matches(uuid,bigint,text)','public.v4_offchain_read_order_candidate(uuid)','public.v4_offchain_create_order_candidate(uuid,bigint,text)','public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text)','public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz)','public.v4_offchain_recover_order_candidate(uuid)','public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean)','public.v4_offchain_read_candidate_notice(uuid)','public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text)','public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text)'] loop
  if pg_catalog.to_regprocedure(f) is null or (select prosecdef from pg_catalog.pg_proc where oid=pg_catalog.to_regprocedure(f)) then raise exception 'Missing or definer candidate RPC: %',f;end if;
  if pg_catalog.has_function_privilege('anon',f,'EXECUTE') or pg_catalog.has_function_privilege('authenticated',f,'EXECUTE') then raise exception 'Public candidate RPC grant: %',f;end if;
 end loop;
 if pg_catalog.has_function_privilege('service_role','public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text)','EXECUTE') then raise exception 'Legacy hash-only mutation callable';end if;
end $fn$;
set local role anon;
do $fn$
begin
 begin perform 1 from public.v4_offchain_order_candidates; raise exception 'Anonymous table read allowed'; exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_recover_order_candidate(gen_random_uuid()); raise exception 'Anonymous recovery allowed'; exception when insufficient_privilege then null;end;
end $fn$;
reset role;
set local role authenticated;
do $fn$
begin
 begin perform 1 from public.v4_offchain_chain_hash_claims; raise exception 'Authenticated ledger read allowed'; exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_create_order_candidate(gen_random_uuid(),1,repeat('a',64)); raise exception 'Authenticated create allowed'; exception when insufficient_privilege then null;end;
end $fn$;
rollback;

-- Disposable synthetic evidence only. Signature verification is tested separately.
begin;
set local role service_role;
do $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; e jsonb; r jsonb; cid uuid; chain_id bigint; event_id bigint; head text; p jsonb; q jsonb; ev jsonb; req uuid:=gen_random_uuid(); rr public.v4_offchain_eligibility_reviews%rowtype; ts bigint; n jsonb; nid uuid; nr uuid:=gen_random_uuid(); k text; before_orders bigint; before_delivery bigint; before_notices bigint; original_event bigint;
begin
 if has_function_privilege('service_role','public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz)','EXECUTE') or has_table_privilege('service_role','public.v4_offchain_candidate_delivery_evidence','UPDATE') then raise exception 'Candidate evidence permissions leaked';end if;
 select count(*) into before_orders from public.v4_offchain_orders;
 select count(*) into before_delivery from public.v4_offchain_delivery;
 select count(*) into before_notices from public.v4_offchain_delivery_notices;
 select * into strict a from public.v4_offchain_payment_attempts;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 select * into strict rr from public.v4_offchain_eligibility_reviews where id=a.review_id;
 head:='(-1,8000000000000000,100):'||repeat('A',64)||':'||repeat('B',64);
 e:=jsonb_build_object('networkGlobalId',-3,'reviewId',a.review_id,'admission',j.snapshot->>'admission_address','bodyHash',a.body_hash,'quoteHash',j.request->>'quoteHash','amountNano',((j.snapshot->>'price_nano')::numeric+200000000)::text,'classification','authenticated_historical_review_only','buyerTransactionHash',repeat('1',64),'admissionTransactionHash',repeat('2',64),'messageHash',repeat('3',64),'postStateHash',repeat('4',64),'historicalEvidenceHash',repeat('5',64),'evidenceHash',repeat('6',64),'archiveHash',repeat('7',64),'headSeqno',100,'head',head,'headTime',floor(extract(epoch from clock_timestamp())),'depth',12,'fundedAt',floor(extract(epoch from clock_timestamp()))-86401,'previousHead',null,'historicalPaymentAuthenticated',true,'latestAdmissionStateVerified',true,'reviewDepthSatisfied',true,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false,'maySign',false,'mayNotifyDelivery',false,'refundAuthorized',false,'independentLiveSignerEvidenceVerified',false);
 foreach k in array array['paymentConfirmed','mayMarkPaid','mayBroadcast','maySign','mayNotifyDelivery','refundAuthorized','independentLiveSignerEvidenceVerified'] loop
  if public.v4_offchain_append_chain_review(a.attempt_id,null,e||jsonb_build_object(k,true),null) is not null then raise exception 'Authority escalation accepted: %',k;end if;
 end loop;
 if public.v4_offchain_append_chain_review(a.attempt_id,null,e||jsonb_build_object('networkGlobalId',-239),null) is not null then raise exception 'Mainnet chain evidence accepted';end if;
 if public.v4_offchain_append_chain_review(a.attempt_id,null,e||jsonb_build_object('messageHash',e->>'buyerTransactionHash'),null) is not null then raise exception 'Cross-kind hash replay accepted';end if;
 r:=public.v4_offchain_append_chain_review(a.attempt_id,null,e,null);chain_id:=(r->>'eventId')::bigint;
 if r->>'status' is distinct from 'review_only' then raise exception 'Chain fixture failed';end if;

 r:=public.v4_offchain_create_order_candidate(a.attempt_id,chain_id,repeat('7',64));cid:=(r->>'candidateId')::uuid;event_id:=(r->>'eventId')::bigint;
 if cid is null then raise exception 'Candidate setup failed';end if;
 original_event:=event_id;
 if public.v4_offchain_create_order_candidate(a.attempt_id,chain_id,repeat('7',64))->>'candidateId' is distinct from cid::text then raise exception 'Recovery created another order';end if;
 ts:=floor(extract(epoch from clock_timestamp()));
 p:=jsonb_build_object('sourceId','observer_a','botId','991001','publicKey',repeat('a',64),'observationId',gen_random_uuid(),'observedAt',ts,'sellerStatus','creator','recipientStatus','member','outcome','seller_owner','packetHash',repeat('b',64),'signature',repeat('a',128));
 q:=p||jsonb_build_object('sourceId','observer_b','botId','991002','publicKey',repeat('c',64),'observationId',gen_random_uuid(),'packetHash',repeat('d',64));
 ev:=jsonb_build_object('candidateId',cid,'attemptId',a.attempt_id,'reviewId',a.review_id,'previousEventId',event_id::text,'chainEventId',chain_id::text,'archiveHash',repeat('7',64),'chatId',j.snapshot->>'chat_id','chatType',j.snapshot->>'chat_type','username',j.snapshot->>'username','sellerId',j.snapshot->>'seller_id','recipientId',j.snapshot->>'recipient_id','fixtureOnly',true,'networkGlobalId',-3,'independentLiveOwnershipVerified',false,'observedOutcome','seller_owner','observers',jsonb_build_array(p,q),'observationHash',repeat('e',64),'paymentConfirmed',false,'realOrderCreated',false,'mayNotifyDelivery',false,'mayBroadcast',false,'refundAuthorized',false);
 foreach k in array array['candidateId','attemptId','reviewId','previousEventId','chainEventId','archiveHash','chatId','chatType','username','sellerId','recipientId'] loop
  if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'observe_ownership',ev||jsonb_build_object(k,'tampered'),null,null,null,null) is not null then raise exception 'Delivery binding tampered: %',k;end if;
 end loop;
 if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'observe_ownership',ev||jsonb_build_object('observers',jsonb_build_array(p||jsonb_build_object('observedAt',ts-31),q)),null,null,null,null) is not null then raise exception 'Expired observer accepted';end if;
 if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'observe_ownership',ev||jsonb_build_object('observers',jsonb_build_array(p,p)),null,null,null,null) is not null then raise exception 'Duplicate observer accepted';end if;
 if (select count(*) from public.v4_offchain_candidate_observer_claims)<>0 or public.v4_offchain_read_order_candidate(cid)->>'eventId' is distinct from original_event::text then raise exception 'Rejected evidence mutated state';end if;
 if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'request_cancel',ev,gen_random_uuid(),rr.buyer_session,a.buyer_id,rr.buyer_verified_at) is not null then raise exception 'Foreign cancellation accepted';end if;
 r:=public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'request_cancel',ev,a.buyer_actor,rr.buyer_session,a.buyer_id,rr.buyer_verified_at);
 if r->>'state' is distinct from 'cancel_review' or r->'refundAuthorized' is distinct from 'false'::jsonb then raise exception 'Bound cancellation rejected';end if;
 if public.v4_offchain_review_candidate_delivery(cid,event_id,chain_id,repeat('7',64),req,'request_cancel',ev,a.buyer_actor,rr.buyer_session,a.buyer_id,rr.buyer_verified_at)->>'eventId' is distinct from r->>'eventId' then raise exception 'Cancellation idempotency failed';end if;
 if (select count(*) from public.v4_offchain_candidate_observer_claims)<>2 or (select count(*) from public.v4_offchain_candidate_delivery_evidence)<>1 then raise exception 'Evidence not atomic';end if;
 if public.v4_offchain_review_candidate_delivery(cid,(r->>'eventId')::bigint,chain_id,repeat('7',64),gen_random_uuid(),'observe_ownership',ev||jsonb_build_object('previousEventId',r->>'eventId'),null,null,null,null) is not null then raise exception 'Observation replay accepted';end if;
 event_id:=(r->>'eventId')::bigint;
 if has_table_privilege('authenticated','public.v4_offchain_candidate_notices','SELECT') or has_table_privilege('service_role','public.v4_offchain_candidate_notice_results','UPDATE') or has_function_privilege('anon','public.v4_offchain_recover_order_candidate(uuid)','EXECUTE') then raise exception 'Recovery permission leak';end if;
 if public.v4_offchain_recover_order_candidate(a.attempt_id)->>'candidateId' is distinct from cid::text or public.v4_offchain_recover_order_candidate(gen_random_uuid()) is not null then raise exception 'Recovery identity mismatch';end if;
 if public.v4_offchain_reconcile_order_candidate(a.attempt_id,chain_id+1,true) is not null then raise exception 'Stale reconciliation accepted';end if;
 n:=public.v4_offchain_prepare_candidate_notice(cid,event_id,chain_id,repeat('7',64));nid:=(n->>'noticeId')::uuid;
 if n->>'outcome' is distinct from 'pending_simulation' or n->'maySend' is distinct from 'false'::jsonb then raise exception 'Notice not isolated';end if;
 if public.v4_offchain_prepare_candidate_notice(cid,event_id,chain_id,repeat('7',64))->>'noticeId' is distinct from nid::text or (select count(*) from public.v4_offchain_candidate_notices)<>1 then raise exception 'Duplicate notice';end if;
 if public.v4_offchain_record_candidate_notice_simulation(nid,nr,'sent') is not null then raise exception 'Real send result accepted';end if;
 r:=public.v4_offchain_reconcile_order_candidate(a.attempt_id,chain_id,true);
 if r->>'state' is distinct from 'quarantined' or public.v4_offchain_read_candidate_notice(nid)->>'outcome' is distinct from 'blocked' then raise exception 'Archive failure did not block notice';end if;
 if public.v4_offchain_prepare_candidate_notice(cid,event_id,chain_id,repeat('7',64)) is not null then raise exception 'Quarantined notice prepared';end if;
 n:=public.v4_offchain_record_candidate_notice_simulation(nid,nr,'simulated');
 if n->>'outcome' is distinct from 'blocked' or n->'maySend' is distinct from 'false'::jsonb then raise exception 'Stale simulation not blocked';end if;
 if public.v4_offchain_record_candidate_notice_simulation(nid,gen_random_uuid(),'simulated') is not null then raise exception 'Notice result overwritten';end if;
 if (select count(*) from public.v4_offchain_candidate_notice_results)<>1 or (select count(*) from public.v4_offchain_order_candidate_events where state='quarantined')<>1 then raise exception 'Isolation record mismatch';end if;
 if (select count(*) from public.v4_offchain_orders)<>before_orders or (select count(*) from public.v4_offchain_delivery)<>before_delivery or (select count(*) from public.v4_offchain_delivery_notices)<>before_notices then raise exception 'Candidate path changed real trade or delivery tables';end if;
 if (select count(*) from public.v4_offchain_chain_hash_claims where attempt_id=a.attempt_id)<>3 then raise exception 'Quarantine released global claims';end if;
end $fn$;
rollback;
