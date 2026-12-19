-- Execute only after quarantine in disposable CI.
do $r5q$
begin
 if exists(select 1 from v4_channel_admin_private.r5_session_guard where closed_at is null) or exists(select 1 from public.v4_offchain_test_wallet_challenges where revoked_at is null) then raise exception 'quarantine left live state';end if;
 if not exists(select 1 from public.v4_offchain_test_wallet_proofs) then raise exception 'proof evidence lost';end if;
 if has_function_privilege('service_role','public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','EXECUTE') or has_function_privilege('service_role','public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)','EXECUTE') then raise exception 'quarantine RPC still enabled';end if;
 raise notice 'PASS forward-only quarantine preserves proof records and disables issuance/consume';
end $r5q$;
