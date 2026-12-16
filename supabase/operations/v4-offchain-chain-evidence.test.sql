-- Runs after the P3.4 parallel attempt fixture. Never install test data in production.
begin;
set local role service_role;
do $fn$
declare a public.v4_offchain_payment_attempts%rowtype; j public.v4_offchain_signing_jobs%rowtype; e jsonb; r jsonb; id bigint; head text;
begin
 if has_table_privilege('authenticated','public.v4_offchain_chain_review_events','SELECT') or has_table_privilege('service_role','public.v4_offchain_chain_hash_claims','DELETE') or has_table_privilege('service_role','public.v4_offchain_chain_review_events','UPDATE') or has_function_privilege('anon','public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text)','EXECUTE') then raise exception 'Journal permissions leaked';end if;
 select * into strict a from public.v4_offchain_payment_attempts;
 select * into strict j from public.v4_offchain_signing_jobs where review_id=a.review_id;
 head:='(-1,8000000000000000,100):'||repeat('A',64)||':'||repeat('B',64);
 e:=jsonb_build_object('networkGlobalId',-3,'reviewId',a.review_id,'admission',j.snapshot->>'admission_address','bodyHash',a.body_hash,'quoteHash',j.request->>'quoteHash','amountNano',((j.snapshot->>'price_nano')::numeric+200000000)::text,'classification','authenticated_historical_review_only','buyerTransactionHash',repeat('1',64),'admissionTransactionHash',repeat('2',64),'messageHash',repeat('3',64),'postStateHash',repeat('4',64),'historicalEvidenceHash',repeat('5',64),'evidenceHash',repeat('6',64),'archiveHash',repeat('7',64),'headSeqno',100,'head',head,'headTime',floor(extract(epoch from clock_timestamp())),'previousHead',null,'paymentConfirmed',false,'mayMarkPaid',false,'mayBroadcast',false,'maySign',false,'mayNotifyDelivery',false,'refundAuthorized',false,'independentLiveSignerEvidenceVerified',false);
 if public.v4_offchain_append_chain_review(a.attempt_id,null,e||'{"networkGlobalId":-239}',null) is not null then raise exception 'Mainnet accepted';end if;
 if public.v4_offchain_append_chain_review(a.attempt_id,null,e||'{"mayMarkPaid":true}',null) is not null then raise exception 'Payment authority accepted';end if;
 if public.v4_offchain_append_chain_review(a.attempt_id,null,e-'archiveHash',null) is not null then raise exception 'Missing archive accepted';end if;
 r:=public.v4_offchain_append_chain_review(a.attempt_id,null,e,null);id:=(r->>'eventId')::bigint;
 if r->>'status' is distinct from 'review_only' or r->'paymentConfirmed' is distinct from 'false'::jsonb or (select count(*) from public.v4_offchain_chain_hash_claims)<>3 then raise exception 'Evidence not stored';end if;
 if public.v4_offchain_append_chain_review(a.attempt_id,null,e,null) is not null then raise exception 'Stale CAS accepted';end if;
 begin
  insert into public.v4_offchain_chain_hash_claims values(repeat('1',64),a.attempt_id,'message');
  raise exception 'Cross-kind replay accepted';
 exception when unique_violation then null;end;
 r:=public.v4_offchain_append_chain_review(a.attempt_id,id,e||jsonb_build_object('previousHead',head),null);
 if (r->>'eventId')::bigint is distinct from id then raise exception 'Duplicate head appended';end if;
 e:=e||jsonb_build_object('previousHead',head,'head','(-1,8000000000000000,100):'||repeat('C',64)||':'||repeat('B',64));
 r:=public.v4_offchain_append_chain_review(a.attempt_id,id,e,null);
 if r->>'status' is distinct from 'quarantined' or r->'evidence'->>'head' is distinct from e->>'head' or (select count(*) from public.v4_offchain_chain_hash_claims)<>3 then raise exception 'Fork not quarantined';end if;
 if public.v4_offchain_append_chain_review(a.attempt_id,(r->>'eventId')::bigint,e,null)->>'status' is distinct from 'quarantined' then raise exception 'Quarantine cleared';end if;
end $fn$;
rollback;
