begin;
do $fn$
declare t text; f text; r text; p text;
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname='v4_offchain_candidate_operator' and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit) then raise exception 'Unsafe operator role';end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  if pg_catalog.pg_has_role(r,'v4_offchain_candidate_operator','MEMBER') then raise exception 'Operator membership leaked: %',r;end if;
  foreach t in array array['public.v4_offchain_chain_hash_claims','public.v4_offchain_chain_review_events','public.v4_offchain_order_candidates','public.v4_offchain_order_candidate_events','public.v4_offchain_candidate_delivery_evidence','public.v4_offchain_candidate_observer_claims','public.v4_offchain_candidate_notices','public.v4_offchain_candidate_notice_results'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] loop
    if pg_catalog.has_table_privilege(r,t,p) then raise exception 'Generic role has downstream ledger privilege: % % %',r,t,p;end if;
   end loop;
  end loop;
  foreach f in array array['public.v4_offchain_read_chain_review(uuid)','public.v4_offchain_candidate_chain_matches(uuid,bigint,text)','public.v4_offchain_read_order_candidate(uuid)','public.v4_offchain_recover_order_candidate(uuid)','public.v4_offchain_read_candidate_notice(uuid)','public.v4_offchain_append_chain_review(uuid,bigint,jsonb,text)','public.v4_offchain_create_order_candidate(uuid,bigint,text)','public.v4_offchain_review_candidate_delivery(uuid,bigint,bigint,text,uuid,text,jsonb,uuid,uuid,text,timestamptz)','public.v4_offchain_reconcile_order_candidate(uuid,bigint,boolean)','public.v4_offchain_prepare_candidate_notice(uuid,bigint,bigint,text)','public.v4_offchain_record_candidate_notice_simulation(uuid,uuid,text)'] loop
   if pg_catalog.has_function_privilege(r,f,'EXECUTE') then raise exception 'Generic role has downstream RPC privilege: % %',r,f;end if;
  end loop;
 end loop;
 foreach t in array array['public.v4_offchain_chain_hash_claims','public.v4_offchain_chain_review_events','public.v4_offchain_order_candidates','public.v4_offchain_order_candidate_events','public.v4_offchain_candidate_delivery_evidence','public.v4_offchain_candidate_observer_claims','public.v4_offchain_candidate_notices','public.v4_offchain_candidate_notice_results'] loop
  if not pg_catalog.has_table_privilege('v4_offchain_candidate_operator',t,'SELECT') or not pg_catalog.has_table_privilege('v4_offchain_candidate_operator',t,'INSERT') then raise exception 'Missing operator rights: %',t;end if;
  foreach p in array array['UPDATE','DELETE','TRUNCATE','TRIGGER'] loop
   if pg_catalog.has_table_privilege('v4_offchain_candidate_operator',t,p) then raise exception 'Mutable operator ledger: % %',t,p;end if;
  end loop;
 end loop;
 foreach t in array array['public.v4_offchain_payment_attempts','public.v4_offchain_signing_jobs'] loop
  if not pg_catalog.has_table_privilege('v4_offchain_candidate_operator',t,'SELECT') or pg_catalog.has_table_privilege('v4_offchain_candidate_operator',t,'INSERT') then raise exception 'Unsafe upstream rights: %',t;end if;
 end loop;
 if pg_catalog.has_function_privilege('v4_offchain_candidate_operator','public.v4_offchain_advance_order_candidate(uuid,bigint,bigint,text,uuid,text,text)','EXECUTE') then raise exception 'Legacy mutation callable';end if;
end $fn$;
set local role service_role;
do $fn$
begin
 begin insert into public.v4_offchain_chain_hash_claims(chain_hash,attempt_id,kind) values(repeat('f',64),gen_random_uuid(),'message');raise exception 'Service insert unexpectedly allowed';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_append_chain_review(gen_random_uuid(),null,null,'archive');raise exception 'Service journal RPC unexpectedly allowed';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_recover_order_candidate(gen_random_uuid());raise exception 'Service recovery RPC unexpectedly allowed';exception when insufficient_privilege then null;end;
end $fn$;
reset role;
set local role v4_offchain_candidate_operator;
do $fn$
declare o public.v4_offchain_order_candidates%rowtype; c jsonb; v jsonb;
begin
 select * into strict o from public.v4_offchain_order_candidates where chat_id like '-100880000000%' order by chat_id limit 1;
 c:=public.v4_offchain_read_chain_review(o.attempt_id);
 v:=public.v4_offchain_recover_order_candidate(o.attempt_id);
 if v->>'candidateId' is distinct from o.candidate_id::text or c->>'eventId' is null then raise exception 'Operator recovery inaccessible';end if;
 v:=public.v4_offchain_reconcile_order_candidate(o.attempt_id,(c->>'eventId')::bigint,true);
 if v->>'state' is distinct from 'quarantined' or v->'paymentConfirmed' is distinct from 'false'::jsonb then raise exception 'Operator reconciliation failed';end if;
 if (select count(*) from public.v4_offchain_chain_hash_claims where attempt_id=o.attempt_id)<>3 then raise exception 'Quarantine released claims';end if;
 begin update public.v4_offchain_order_candidates set fixture_only=false where candidate_id=o.candidate_id;raise exception 'Operator ledger update allowed';exception when insufficient_privilege then null;end;
end $fn$;
rollback;
