-- Disposable fixture post-quarantine only. Review candidate, NOT a production migration.
-- Candidate wrappers are already stopped. Do not revoke these shared invoker
-- dependencies during normal operation; all consumers must be independently inventoried.
begin;
revoke execute on function public.v4_telegram_login_start(uuid,uuid,text,text,text),public.v4_telegram_login_claim(uuid,uuid,text),public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text),public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text),public.v4_telegram_login_logout(uuid,uuid) from service_role;
revoke insert,update,delete on public.v4_telegram_login_challenges,public.v4_telegram_identities,public.v4_offchain_test_wallet_challenges,public.v4_offchain_test_wallet_proofs from service_role;
do $r5stop$
declare sig text; role_name text; tab text;
begin
 foreach sig in array array['v4_telegram_login_start(uuid,uuid,text,text,text)','v4_telegram_login_claim(uuid,uuid,text)','v4_telegram_login_finish(uuid,uuid,text,text,text,text,text)','v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text)','v4_telegram_login_logout(uuid,uuid)'] loop
  foreach role_name in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(role_name,'public.'||sig,'EXECUTE') then raise exception 'legacy grant remains';end if;
  end loop;
 end loop;
 foreach tab in array array['v4_telegram_login_challenges','v4_telegram_identities','v4_offchain_test_wallet_challenges','v4_offchain_test_wallet_proofs'] loop
  if has_table_privilege('service_role','public.'||tab,'INSERT,UPDATE,DELETE') then raise exception 'direct legacy write remains';end if;
 end loop;
 raise notice 'PASS synthetic full-stop legacy ACL and direct writes denied';
end $r5stop$;
rollback;
-- Prior quarantine remains effective; this additional rehearsal is rolled back.
