-- Test actual service-role execution in the synthetic schema, not only owner privileges.
begin;
insert into v4_channel_admin_private.fixture_sessions values('00000000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000042','synthetic','2026-01-01Z');
insert into v4_channel_admin_private.r5_session_guard(actor,session_id,telegram_id,revision) select actor,session_id,id,revision from v4_channel_admin_private.fixture_sessions where actor='00000000-0000-4000-8000-000000000041';
set local role service_role;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000041';s uuid:='00000000-0000-4000-8000-000000000042';r timestamptz:='2026-01-01Z';p text:='offchain-test-v1:'||repeat('d',64);
begin
 if not public.r5_issue_test_wallet_attempt(a,s,'synthetic',r,p) then raise exception 'service issue denied';end if;
 if not public.r5_close_wallet_session(a,s,'synthetic',r) then raise exception 'service logout denied';end if;
 if public.r5_issue_test_wallet_attempt(a,s,'synthetic',r,'offchain-test-v1:'||repeat('e',64)) then raise exception 'closed issuance';end if;
end $$;
reset role;
do $$
declare role_name text; f text;
begin
 foreach role_name in array array['anon','authenticated'] loop
  foreach f in array array['r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','r5_close_wallet_session(uuid,uuid,text,timestamptz)','r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text)','v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)'] loop
   if has_function_privilege(role_name,'public.'||f,'EXECUTE') then raise exception 'client RPC allowed';end if;
  end loop;
  if has_table_privilege(role_name,'public.v4_offchain_test_wallet_challenges','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege(role_name,'public.v4_offchain_test_wallet_proofs','SELECT,INSERT,UPDATE,DELETE') or has_schema_privilege(role_name,'v4_channel_admin_private','USAGE') then raise exception 'client direct access';end if;
 end loop;
 raise notice 'PASS synthetic service role and client ACL boundaries';
end $$;
rollback;
