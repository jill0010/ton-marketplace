-- Final matrix after the isolated operator profile, not a production migration.
begin;
do $fn$
declare t text; f text; r text; p text; want boolean;
begin
 foreach t in array array['public.v4_offchain_signing_jobs','public.v4_offchain_signer_claims','public.v4_offchain_payment_attempts','public.v4_offchain_payment_attempt_results','public.v4_offchain_payment_fixture_artifacts','public.v4_offchain_test_wallet_challenges','public.v4_offchain_test_wallet_proofs','public.v4_offchain_chain_hash_claims','public.v4_offchain_chain_review_events','public.v4_offchain_order_candidates','public.v4_offchain_order_candidate_events','public.v4_offchain_candidate_delivery_evidence','public.v4_offchain_candidate_observer_claims','public.v4_offchain_candidate_notices','public.v4_offchain_candidate_notice_results'] loop
  if not coalesce((select relrowsecurity from pg_catalog.pg_class where oid=pg_catalog.to_regclass(t)),false) then raise exception 'Missing RLS: %',t;end if;
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    want:=(r='service_role' and t=any(array['public.v4_offchain_signing_jobs','public.v4_offchain_signer_claims','public.v4_offchain_payment_attempts','public.v4_offchain_payment_attempt_results','public.v4_offchain_payment_fixture_artifacts','public.v4_offchain_test_wallet_challenges','public.v4_offchain_test_wallet_proofs']) and p in ('SELECT','INSERT'))
      or (r='v4_offchain_candidate_operator' and ((t=any(array['public.v4_offchain_chain_hash_claims','public.v4_offchain_chain_review_events','public.v4_offchain_order_candidates','public.v4_offchain_order_candidate_events','public.v4_offchain_candidate_delivery_evidence','public.v4_offchain_candidate_observer_claims','public.v4_offchain_candidate_notices','public.v4_offchain_candidate_notice_results']) and p in ('SELECT','INSERT')) or (t=any(array['public.v4_offchain_payment_attempts','public.v4_offchain_signing_jobs']) and p='SELECT')));
    if pg_catalog.has_table_privilege(r,t,p) is distinct from want then raise exception 'Final table matrix mismatch: % % % expected %',r,t,p,want;end if;
   end loop;
  end loop;
 end loop;
 foreach f in array array['public.v4_offchain_bind_signing_job(uuid,uuid,text,timestamptz,uuid,jsonb)','public.v4_offchain_claim_signing_job(uuid,jsonb,integer,text)','public.v4_offchain_claim_payment_attempt(uuid,uuid,text,timestamptz,uuid,jsonb,text)','public.v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text)','public.v4_offchain_read_payment_attempt(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_list_payment_attempts(uuid,uuid,text,timestamptz,text)','public.v4_offchain_read_payment_fixture(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text)','public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)','public.v4_offchain_claim_verified_payment_fixture(uuid,uuid,text,timestamptz,uuid,jsonb,text)','public.v4_offchain_provision_payment_fixture(uuid,jsonb,jsonb)','public.v4_offchain_read_chain_review(uuid)','public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text)','public.v4_offchain_candidate_chain_matches(uuid,bigint,text)','public.v4_offchain_read_order_candidate(uuid)','public.v4_offchain_create_order_candidate(uuid,bigint,text)','public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text)','public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz)','public.v4_offchain_recover_order_candidate(uuid)','public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean)','public.v4_offchain_read_candidate_notice(uuid)','public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text)','public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text)'] loop
  if pg_catalog.to_regprocedure(f) is null or (select prosecdef from pg_catalog.pg_proc where oid=pg_catalog.to_regprocedure(f)) then raise exception 'Candidate RPC missing or elevated: %',f;end if;
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   want:=(r='v4_offchain_candidate_operator' and f=any(array['public.v4_offchain_read_chain_review(uuid)','public.v4_offchain_candidate_chain_matches(uuid,bigint,text)','public.v4_offchain_read_order_candidate(uuid)','public.v4_offchain_recover_order_candidate(uuid)','public.v4_offchain_read_candidate_notice(uuid)','public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text)','public.v4_offchain_create_order_candidate(uuid,bigint,text)','public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz)','public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean)','public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text)','public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text)']))
      or (r='service_role' and not(f=any(array['public.v4_offchain_read_chain_review(uuid)','public.v4_offchain_candidate_chain_matches(uuid,bigint,text)','public.v4_offchain_read_order_candidate(uuid)','public.v4_offchain_recover_order_candidate(uuid)','public.v4_offchain_read_candidate_notice(uuid)','public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text)','public.v4_offchain_create_order_candidate(uuid,bigint,text)','public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz)','public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean)','public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text)','public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text)','public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text)'])));
   if pg_catalog.has_function_privilege(r,f,'EXECUTE') is distinct from want then raise exception 'Final RPC matrix mismatch: % % expected %',r,f,want;end if;
  end loop;
 end loop;
 foreach t in array array['public.v4_offchain_chain_review_events_event_id_seq','public.v4_offchain_order_candidate_events_event_id_seq'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   foreach p in array array['USAGE','SELECT','UPDATE'] loop
    if pg_catalog.has_sequence_privilege(r,t,p) is distinct from (r='v4_offchain_candidate_operator' and p='USAGE') then raise exception 'Final sequence matrix mismatch: % % %',r,t,p;end if;
   end loop;
  end loop;
 end loop;
 if exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles r on r.oid=m.roleid or r.oid=m.member where r.rolname='v4_offchain_candidate_operator') then raise exception 'Operator membership exists';end if;
 foreach t in array array['public.v4_offchain_orders','public.v4_offchain_delivery','public.v4_offchain_delivery_notices'] loop
  foreach p in array array['INSERT','UPDATE','DELETE','TRUNCATE'] loop
   if pg_catalog.has_table_privilege('v4_offchain_candidate_operator',t,p) then raise exception 'Operator real trade mutation: % %',t,p;end if;
  end loop;
 end loop;
end $fn$;
set local role v4_offchain_candidate_operator;
do $fn$
begin
 begin perform 1 from public.v4_offchain_orders;raise exception 'Operator real order read allowed';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_claim_payment_attempt(null,null,null,null,null,null,null);raise exception 'Operator upstream claim callable';exception when insufficient_privilege then null;end;
end $fn$;
rollback;
