-- Disposable integrated DB only, after OAuth candidate install and profile rollback.
begin;
do $acl$
declare r text; f text; t text;
begin
 foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
  foreach t in array array['public.v4_telegram_identities','public.v4_telegram_login_challenges'] loop
   if has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'integrated direct identity privilege remains % %',r,t;end if;
  end loop;
  foreach f in array array['public.v4_telegram_login_start(uuid,uuid,text,text,text)','public.v4_telegram_login_claim(uuid,uuid,text)','public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text)','public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text)','public.v4_telegram_login_logout(uuid,uuid)'] loop
   if has_function_privilege(r,f,'EXECUTE') then raise exception 'integrated legacy OAuth callable % %',r,f;end if;
  end loop;
  foreach f in array array['public.r5_oauth_start(uuid,uuid,text,text,text)','public.r5_oauth_claim(uuid,uuid,text)','public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text)','public.r5_oauth_logout(uuid,uuid,text,timestamptz)','public.r5_lookup_live_identity(uuid,uuid)'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'integrated candidate ACL % %',r,f;end if;
  end loop;
 end loop;
end $acl$;
set local role service_role;
do $denial$ begin
 begin perform 1 from public.v4_telegram_identities where false;raise exception 'direct identity read admitted';exception when insufficient_privilege then null;end;
 begin perform 1 from public.v4_telegram_login_challenges where false;raise exception 'direct challenge read admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_read_intent(null,null,null,null,null);raise exception 'legacy shared reader unexpectedly executable after closure';exception when insufficient_privilege then null;end;
end $denial$;
reset role;
set local role v4_offchain_candidate_operator;
do $denial$ begin
 begin perform public.r5_oauth_start(null,null,null,null,null);raise exception 'candidate operator can invoke OAuth';exception when insufficient_privilege then null;end;
end $denial$;
reset role;
rollback;
select 'PASS actual integrated legacy direct identity read/write and OAuth closure; candidate operator denial; legacy reader fails closed (migration required)';
