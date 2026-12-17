-- Synthetic isolated CI only; rolled back before the existing 8-way chain race.
begin;
set local role service_role;
do $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; e jsonb; r jsonb; cid uuid; chain_id bigint; event_id bigint; req uuid:=gen_random_uuid(); head text; before_orders bigint; before_delivery bigint;
begin
 if has_table_privilege('anon','public.v4_offchain_order_candidates','SELECT') or has_table_privilege('authenticated','public.v4_offchain_order_candidate_events','INSERT') or has_table_privilege('service_role','public.v4_offchain_order_candidates','UPDATE') or has_table_privilege('service_role','public.v4_offchain_order_candidate_events','DELETE') or has_function_privilege('authenticated','public.v4_offchain_create_order_candidate(uuid,bigint,text)','EXECUTE') then raise exception 'Candidate permissions leaked';end if;
 select count(*) into before_orders from public.v4_offchain_orders;
 select count(*) into before_delivery from public.v4_offchain_delivery;
 select * into strict a from public.v4_offchain_payment_attempts;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 if public.v4_offchain_create_order_candidate(a.attempt_id,1,repeat('7',64)) is not null then raise exception 'Missing proof accepted';end if;
 head:='(-1,8000000000000000,100):'||repeat('A',64)||':'||repeat('B',64);
 e:=jsonb_build_object('networkGlobalId',-3,'reviewId',a.review_id,'admission',j.snapshot->>'admission_address','bodyHash',a.body_hash,'quoteHash',j.request->>'quoteHash','amountNano',((j.snapshot->>'price_nano')::numeric+200000000)::text,'classification','authenticated_historical_review_only','buyerTransactionHash',repeat('1',64),'admissionTransactionHash',repeat('2',64),'messageHash',repeat('3',64),'postStateHash',repeat('4',64),'historicalEvidenceHash',repeat('5',64),'evidenceHash',repeat('6',64),'archiveHash',repeat('7',64),'headSeqno',100,'head',head,'headTime',floor(extract(epoch from clock_timestamp())),'depth',12,'fundedAt',floor(extract(epoch from clock_timestamp()))-86401,'previousHead',null,'historicalPaymentAuthenticated',true,'latestAdmissionStateVerified',true,'reviewDepthSatisfied',true,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false,'maySign',false,'mayNotifyDelivery',false,'refundAuthorized',false,'independentLiveSignerEvidenceVerified',false);
 begin
  r:=public.v4_offchain_append_chain_review(a.attempt_id,null,e-'fundedAt',null);
  if r->>'status' is distinct from 'review_only' then raise exception 'Missing timestamp fixture failed';end if;
  if public.v4_offchain_create_order_candidate(a.attempt_id,(r->>'eventId')::bigint,repeat('7',64)) is not null then raise exception 'Missing fundedAt accepted';end if;
  raise exception using errcode='ZX001',message='Rollback negative fixture';
 exception when sqlstate 'ZX001' then null;
 end;
 begin
  r:=public.v4_offchain_append_chain_review(a.attempt_id,null,e||jsonb_build_object('fundedAt','malformed'),null);
  if r->>'status' is distinct from 'review_only' then raise exception 'Malformed timestamp fixture failed';end if;
  if public.v4_offchain_create_order_candidate(a.attempt_id,(r->>'eventId')::bigint,repeat('7',64)) is not null then raise exception 'Malformed fundedAt accepted';end if;
  raise exception using errcode='ZX001',message='Rollback negative fixture';
 exception when sqlstate 'ZX001' then null;
 end;
 r:=public.v4_offchain_append_chain_review(a.attempt_id,null,e,null);chain_id:=(r->>'eventId')::bigint;
 if r->>'status' is distinct from 'review_only' then raise exception 'Chain fixture failed';end if;
 if public.v4_offchain_create_order_candidate(a.attempt_id,chain_id,repeat('8',64)) is not null or public.v4_offchain_create_order_candidate(gen_random_uuid(),chain_id,repeat('7',64)) is not null or public.v4_offchain_create_order_candidate(a.attempt_id,chain_id+1,repeat('7',64)) is not null then raise exception 'Foreign or stale proof accepted';end if;
 r:=public.v4_offchain_create_order_candidate(a.attempt_id,chain_id,repeat('7',64));cid:=(r->>'candidateId')::uuid;event_id:=(r->>'eventId')::bigint;
 if r->>'state' is distinct from 'awaiting_delivery_simulation' or r->'realOrderCreated' is distinct from 'false'::jsonb or r->'paymentConfirmed' is distinct from 'false'::jsonb then raise exception 'Invalid candidate';end if;
 if public.v4_offchain_create_order_candidate(a.attempt_id,chain_id,repeat('7',64))->>'candidateId' is distinct from cid::text or (select count(*) from public.v4_offchain_order_candidates)<>1 or (select count(*) from public.v4_offchain_order_candidate_events)<>1 then raise exception 'Duplicate candidate';end if;
 if public.v4_offchain_advance_order_candidate(cid,event_id,chain_id,repeat('7',64),req,'delivered',repeat('a',64)) is not null or public.v4_offchain_advance_order_candidate(cid,event_id+1,chain_id,repeat('7',64),req,'simulate_recipient_owner',repeat('a',64)) is not null then raise exception 'Invalid transition accepted';end if;
 r:=public.v4_offchain_advance_order_candidate(cid,event_id,chain_id,repeat('7',64),req,'simulate_recipient_owner',repeat('a',64));
 if r->>'state' is distinct from 'delivery_review' or r->'mayNotifyDelivery' is distinct from 'false'::jsonb then raise exception 'Simulation failed';end if;
 if public.v4_offchain_advance_order_candidate(cid,event_id,chain_id,repeat('7',64),req,'simulate_recipient_owner',repeat('a',64))->>'eventId' is distinct from r->>'eventId' then raise exception 'Duplicate transition not idempotent';end if;
 if public.v4_offchain_advance_order_candidate(cid,event_id,chain_id,repeat('7',64),req,'simulate_unknown_owner',repeat('a',64)) is not null then raise exception 'Conflicting replay accepted';end if;
 event_id:=(r->>'eventId')::bigint;
 r:=public.v4_offchain_advance_order_candidate(cid,event_id,chain_id,repeat('7',64),gen_random_uuid(),'simulate_seller_owner',repeat('b',64));
 if r->>'state' is distinct from 'disputed' then raise exception 'Ownership conflict not disputed';end if;
 event_id:=(r->>'eventId')::bigint;
 r:=public.v4_offchain_append_chain_review(a.attempt_id,chain_id,null,'continuity');
 if r->>'status' is distinct from 'quarantined' or public.v4_offchain_read_order_candidate(cid)->>'state' is distinct from 'quarantined' then raise exception 'Chain quarantine not propagated';end if;
 if public.v4_offchain_create_order_candidate(a.attempt_id,chain_id,repeat('7',64)) is not null then raise exception 'Quarantined evidence recreated';end if;
 r:=public.v4_offchain_advance_order_candidate(cid,event_id,chain_id,repeat('7',64),gen_random_uuid(),'simulate_recipient_owner',repeat('a',64));
 if r->>'state' is distinct from 'quarantined' or (select count(*) from public.v4_offchain_order_candidate_events where state='quarantined')<>1 then raise exception 'Quarantine not persisted';end if;
 if (select count(*) from public.v4_offchain_orders)<>before_orders or (select count(*) from public.v4_offchain_delivery)<>before_delivery then raise exception 'Real trade side effect';end if;
end $fn$;
rollback;
