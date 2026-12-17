begin;
do $$
declare a uuid:='00000000-0000-4000-8000-000000000001';s uuid:='00000000-0000-4000-8000-000000000002';b uuid:='00000000-0000-4000-8000-000000000003';r timestamptz:=clock_timestamp();p text:='offchain-test-v1:'||repeat('a',64);q text:='offchain-test-v1:'||repeat('b',64);w text:='0:'||repeat('c',64);n bigint:=floor(extract(epoch from r));stamp timestamptz;
begin
 insert into v4_channel_admin_private.fixture_sessions values(a,s,'synthetic',r),(a,b,'synthetic',r);
 insert into v4_channel_admin_private.r5_session_guard(actor,session_id,telegram_id,revision) values(a,s,'synthetic',r),(a,b,'synthetic',r);
 insert into public.v4_offchain_test_wallet_challenges(payload,buyer_actor,buyer_session,buyer_id,buyer_verified_at,issued_at,expires_at) values(p,a,s,'synthetic',r,r,r+interval '120 seconds'),(q,a,s,'synthetic',r,r,r+interval '120 seconds');
 if public.r5_revoke_test_wallet_attempt(a,b,'synthetic',r,p) then raise exception 'cross-session revoke';end if;
 if not public.v4_offchain_consume_test_wallet_challenge(a,s,'synthetic',r,p,w,n) then raise exception 'consume';end if;
 if not public.r5_test_wallet_attempt_valid(a,s,'synthetic',r,p) then raise exception 'valid';end if;
 if not public.r5_revoke_test_wallet_attempt(a,s,'synthetic',r,p) then raise exception 'revoke';end if;
 select revoked_at into stamp from public.v4_offchain_test_wallet_challenges where payload=p;
 if public.r5_test_wallet_attempt_valid(a,s,'synthetic',r,p) or public.v4_offchain_consume_test_wallet_challenge(a,s,'synthetic',r,p,w,n) then raise exception 'revoked reuse';end if;
 if not public.r5_revoke_test_wallet_attempt(a,s,'synthetic',r,p) or not exists(select 1 from public.v4_offchain_test_wallet_challenges where payload=p and revoked_at=stamp) then raise exception 'idempotence';end if;
 if not exists(select 1 from public.v4_offchain_test_wallet_proofs where payload=p) then raise exception 'tombstone lost';end if;
 if not public.r5_revoke_test_wallet_attempt(a,s,'synthetic',r,q) or public.v4_offchain_consume_test_wallet_challenge(a,s,'synthetic',r,q,w,n) then raise exception 'late consume';end if;
 if has_function_privilege('authenticated','public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','EXECUTE') or has_function_privilege('anon','public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text)','EXECUTE') then raise exception 'client execute';end if;
 raise notice 'PASS staging-shaped synthetic revocation persistence and ACL';
end $$;
rollback;
