-- Disposable assembled fixture only. Assert legacy paths remain visible as blockers.
do $r5acl$
declare sig text; role_name text; tab text;
begin
 foreach sig in array array[
 'v4_telegram_login_start(uuid,uuid,text,text,text)',
 'v4_telegram_login_claim(uuid,uuid,text)',
 'v4_telegram_login_finish(uuid,uuid,text,text,text,text,text)',
 'v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text)',
 'v4_telegram_login_logout(uuid,uuid)'
 ] loop
  foreach role_name in array array['anon','authenticated'] loop
   if has_function_privilege(role_name,'public.'||sig,'EXECUTE') then raise exception 'legacy client grant: % %',role_name,sig;end if;
  end loop;
  if not has_function_privilege('service_role','public.'||sig,'EXECUTE') then raise exception 'fixture legacy grant inventory changed: %',sig;end if;
 end loop;
 foreach tab in array array['v4_telegram_login_challenges','v4_telegram_identities','v4_offchain_test_wallet_challenges','v4_offchain_test_wallet_proofs'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=tab and c.relrowsecurity) then raise exception 'missing RLS: %',tab;end if;
  foreach role_name in array array['anon','authenticated'] loop
   if has_table_privilege(role_name,'public.'||tab,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'legacy client table grant: % %',role_name,tab;end if;
  end loop;
 end loop;
 raise notice 'PASS fixture client denial and legacy service grant inventory; legacy call paths remain release blockers';
end $r5acl$;
