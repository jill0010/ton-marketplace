-- Disposable CI only: verify exact preservation, not just nonempty evidence.
do $r5audit$
declare sig text; role_name text;
begin
 if exists((select * from r5_before_proofs except all select * from public.v4_offchain_test_wallet_proofs) union all (select * from public.v4_offchain_test_wallet_proofs except all select * from r5_before_proofs)) then raise exception 'proof set changed';end if;
 if exists((select row_data from r5_before_challenges except all select to_jsonb(c)-'revoked_at' from public.v4_offchain_test_wallet_challenges c) union all (select to_jsonb(c)-'revoked_at' from public.v4_offchain_test_wallet_challenges c except all select row_data from r5_before_challenges)) then raise exception 'challenge evidence changed';end if;
 if exists((select row_data from r5_before_guards except all select to_jsonb(g)-'closed_at' from v4_channel_admin_private.r5_session_guard g) union all (select to_jsonb(g)-'closed_at' from v4_channel_admin_private.r5_session_guard g except all select row_data from r5_before_guards)) then raise exception 'guard evidence changed';end if;
 if exists(select 1 from public.v4_offchain_test_wallet_challenges where revoked_at is null) or exists(select 1 from v4_channel_admin_private.r5_session_guard where closed_at is null) then raise exception 'live attempt after stop';end if;
 foreach sig in array array[
 'r5_register_verified_wallet_session(uuid,uuid,text,timestamptz)',
 'r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)',
 'v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)',
 'r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text)',
 'r5_close_wallet_session(uuid,uuid,text,timestamptz)',
 'r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text)',
 'r5_wallet_session_state(uuid,uuid,text,timestamptz)',
 'r5_oauth_start(uuid,uuid,text,text,text)',
 'r5_oauth_claim(uuid,uuid,text)',
 'r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text)',
 'r5_oauth_logout(uuid,uuid,text,timestamptz)',
 'r5_lookup_live_identity(uuid,uuid)'
 ] loop
  foreach role_name in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(role_name,'public.'||sig,'EXECUTE') then raise exception 'quarantine execute remains: % %',role_name,sig;end if;
  end loop;
 end loop;
 if has_table_privilege('service_role','v4_channel_admin_private.r5_session_guard','INSERT,UPDATE') then raise exception 'guard write grant remains';end if;
 foreach sig in array array['admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text)','admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)'] loop
  foreach role_name in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(role_name,'r5_asset_order_review.'||sig,'EXECUTE') then raise exception 'order admission after quarantine';end if;
  end loop;
 end loop;
 raise notice 'PASS exact proof, challenge and guard evidence preserved; twelve quarantined public RPCs and two order admission RPCs denied for all three roles';
end $r5audit$;
