-- Source-shaped fixture only. Fake state/nonce/subject, no external OAuth.
begin;
insert into auth.sessions(id,user_id) values('00000000-0000-4000-8000-000000000062','00000000-0000-4000-8000-000000000061');
set local role service_role;
do $r5test$
declare a uuid:='00000000-0000-4000-8000-000000000061';s uuid:='00000000-0000-4000-8000-000000000062';r timestamptz;p text:='offchain-test-v1:'||repeat('1',64);q text:='offchain-test-v1:'||repeat('2',64);st text:=repeat('A',43);v text:=repeat('B',42)||'A';n text:=repeat('C',42)||'A';
begin
 if not public.r5_oauth_start(a,s,st,v,n) then raise exception 'start';end if;
 if not exists(select 1 from public.v4_telegram_login_claim(a,s,st)) then raise exception 'claim';end if;
 if not public.r5_oauth_finish_profile(a,s,st,'123','synthetic-subject',null,null,null) then raise exception 'finish';end if;
 if public.r5_oauth_finish_profile(a,s,st,'123','synthetic-subject',null,null,null) then raise exception 'callback replay';end if;
 select verified_at into r from public.r5_lookup_live_identity(a,s);
 if r is null or public.r5_wallet_session_state(a,s,'123',r)<>'ready' then raise exception 'live binding';end if;
 if not public.r5_issue_test_wallet_attempt(a,s,'123',r,p) then raise exception 'first issue';end if;
 if public.r5_issue_test_wallet_attempt(a,s,'123',r,q) or public.r5_wallet_session_state(a,s,'123',r)<>'pending' then raise exception 'second issue';end if;
 if not public.v4_offchain_consume_test_wallet_challenge(a,s,'123',r,p,'0:'||repeat('c',64),floor(extract(epoch from clock_timestamp()))::bigint) then raise exception 'consume';end if;
 if public.v4_offchain_consume_test_wallet_challenge(a,s,'123',r,p,'0:'||repeat('c',64),floor(extract(epoch from clock_timestamp()))::bigint) then raise exception 'duplicate proof';end if;
 if not public.r5_revoke_test_wallet_attempt(a,s,'123',r,p) or public.r5_wallet_session_state(a,s,'123',r)<>'ready' then raise exception 'revoke';end if;
 if not public.r5_issue_test_wallet_attempt(a,s,'123',r,q) then raise exception 'new issue';end if;
 if public.r5_oauth_logout(a,s,'123',r-interval '1 second') then raise exception 'stale logout';end if;
 if not public.r5_oauth_logout(a,s,'123',r) then raise exception 'logout';end if;
 if exists(select 1 from public.r5_lookup_live_identity(a,s)) or public.r5_issue_test_wallet_attempt(a,s,'123',r,p) then raise exception 'logout still live';end if;
 raise notice 'PASS source-shaped OAuth claim/finish replay, live lookup, single attempt, revoke and exact logout';
end $r5test$;
reset role;
do $r5test$
begin
 if not exists(select 1 from public.v4_offchain_test_wallet_proofs where payload='offchain-test-v1:'||repeat('1',64)) then raise exception 'proof marker removed';end if;
 if has_function_privilege('anon','public.r5_lookup_live_identity(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.r5_oauth_logout(uuid,uuid,text,timestamptz)','EXECUTE') or has_schema_privilege('service_role','auth','USAGE') then raise exception 'unexpected ACL';end if;
end $r5test$;
rollback;
