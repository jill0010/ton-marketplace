-- REVIEW ONLY: inspect effective ACL in the assembled disposable r5_lab.
-- CI owner is privileged; this is not a proof of production definer-owner isolation.
do $audit$
declare sig text; r text; oid_now oid; entry pg_catalog.pg_proc%rowtype;
begin
 foreach sig in array array[
 'public.r5_lookup_live_identity(uuid,uuid)','public.r5_oauth_start(uuid,uuid,text,text,text)','public.r5_oauth_claim(uuid,uuid,text)','public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text)','public.r5_oauth_logout(uuid,uuid,text,timestamptz)',
 'public.r5_wallet_session_state(uuid,uuid,text,timestamptz)','public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)','public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','public.r5_close_wallet_session(uuid,uuid,text,timestamptz)','public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text)',
 'r5_asset_order_review.admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text)','r5_asset_order_review.admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)'
 ] loop
  oid_now:=to_regprocedure(sig);
  if oid_now is null then raise exception 'missing candidate %',sig;end if;
  select * into strict entry from pg_catalog.pg_proc where oid=oid_now;
  if not entry.prosecdef or not coalesce(entry.proconfig @> array['search_path=""'],false) then raise exception 'unsafe candidate config %',sig;end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,oid_now,'EXECUTE') is distinct from (r='service_role') then raise exception 'effective candidate grant % %',sig,r;end if;
  end loop;
  if exists(select 1 from pg_catalog.aclexplode(coalesce(entry.proacl,pg_catalog.acldefault('f',entry.proowner))) x where x.privilege_type='EXECUTE' and (x.grantee=0 or (x.grantee<>entry.proowner and x.is_grantable))) then raise exception 'public/grant-option exposure %',sig;end if;
 end loop;
 raise notice 'PASS 13 effective candidate definer ACLs, empty search_path, no PUBLIC or delegated grants; all 13 public/order entrypoints checked; owner-specific audit is separate';
end $audit$;
