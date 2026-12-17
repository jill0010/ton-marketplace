-- Synthetic only: simulate identity revision rollover and same-revision retry.
begin;
do $r5test$
declare a uuid:='00000000-0000-4000-8000-000000000051';s uuid:='00000000-0000-4000-8000-000000000052';r timestamptz:=clock_timestamp()-interval '1 minute';r2 timestamptz:=clock_timestamp();p text:='offchain-test-v1:'||repeat('1',64);q text:='offchain-test-v1:'||repeat('2',64);
begin
 insert into v4_channel_admin_private.fixture_sessions values(a,s,'123',r);
 if not public.r5_register_verified_wallet_session(a,s,'123',r) or not public.r5_register_verified_wallet_session(a,s,'123',r) then raise exception 'registration idempotence';end if;
 if not public.r5_issue_test_wallet_attempt(a,s,'123',r,p) then raise exception 'issue';end if;
 if not public.v4_offchain_consume_test_wallet_challenge(a,s,'123',r,p,'0:'||repeat('c',64),floor(extract(epoch from clock_timestamp()))::bigint) then raise exception 'verify';end if;
 insert into v4_channel_admin_private.fixture_sessions values(a,s,'123',r2);
 if not public.r5_register_verified_wallet_session(a,s,'123',r2) then raise exception 'revision registration';end if;
 if public.r5_register_verified_wallet_session(a,s,'123',r) or public.r5_test_wallet_attempt_valid(a,s,'123',r,p) then raise exception 'old revision reopened';end if;
 if not exists(select 1 from public.v4_offchain_test_wallet_proofs where payload=p) then raise exception 'consumed marker removed';end if;
 if not public.r5_issue_test_wallet_attempt(a,s,'123',r2,q) then raise exception 'new revision issue';end if;
 if not public.r5_close_wallet_session(a,s,'123',r2) or public.r5_register_verified_wallet_session(a,s,'123',r2) then raise exception 'closed revision reopened';end if;
 if has_function_privilege('anon','public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz)','EXECUTE') or has_function_privilege('authenticated','public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz)','EXECUTE') then raise exception 'client registration allowed';end if;
 raise notice 'PASS registration, revision rollover, tombstone retention, closed guard and client ACL';
end $r5test$;
rollback;
