-- Disposable synthetic database only. Verify denial using actual service-role invocation, not only ACL metadata.
begin;
insert into auth.sessions(id,user_id) values
 ('00000000-0000-4000-8000-000000000082','00000000-0000-4000-8000-000000000081'),
 ('00000000-0000-4000-8000-000000000084','00000000-0000-4000-8000-000000000083');
do $acl$
declare sig text; role_name text; tab text;
begin
 foreach role_name in array array['anon','authenticated','service_role'] loop
  foreach sig in array array['v4_telegram_login_start(uuid,uuid,text,text,text)','v4_telegram_login_claim(uuid,uuid,text)','v4_telegram_login_finish(uuid,uuid,text,text,text,text,text)','v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text)','v4_telegram_login_logout(uuid,uuid)','r5_register_verified_wallet_session(uuid,uuid,text,timestamptz)'] loop
   if has_function_privilege(role_name,'public.'||sig,'EXECUTE') then raise exception 'legacy direct grant % %',role_name,sig;end if;
  end loop;
  foreach tab in array array['public.v4_telegram_login_challenges','public.v4_telegram_identities','v4_channel_admin_private.r5_session_guard','public.v4_offchain_test_wallet_challenges','public.v4_offchain_test_wallet_proofs'] loop
   if has_table_privilege(role_name,tab,'INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'direct evidence write % %',role_name,tab;end if;
  end loop;
  foreach sig in array array['r5_oauth_start(uuid,uuid,text,text,text)','r5_oauth_claim(uuid,uuid,text)','r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text)','r5_oauth_logout(uuid,uuid,text,timestamptz)','r5_lookup_live_identity(uuid,uuid)'] loop
   if has_function_privilege(role_name,'public.'||sig,'EXECUTE') is distinct from (role_name='service_role') then raise exception 'candidate ACL % %',role_name,sig;end if;
  end loop;
 end loop;
end $acl$;
set local role service_role;
do $test$
declare a uuid:='00000000-0000-4000-8000-000000000081';s uuid:='00000000-0000-4000-8000-000000000082';other uuid:='00000000-0000-4000-8000-000000000083';other_session uuid:='00000000-0000-4000-8000-000000000084';r timestamptz;st text:=repeat('D',43);
begin
 begin perform public.v4_telegram_login_start(a,s,st,repeat('B',43),repeat('C',43));raise exception 'legacy start allowed';exception when insufficient_privilege then null;end;
 begin update public.v4_telegram_identities set verified_at=clock_timestamp() where session_id=s;raise exception 'direct identity DML allowed';exception when insufficient_privilege then null;end;
 if not public.r5_oauth_start(a,s,st,repeat('B',43),repeat('C',43)) then raise exception 'candidate start';end if;
 begin perform public.v4_telegram_login_claim(a,s,st);raise exception 'legacy claim allowed';exception when insufficient_privilege then null;end;
 if exists(select 1 from public.r5_oauth_claim(other,s,st)) or exists(select 1 from public.r5_oauth_claim(a,other_session,st)) then raise exception 'claim scope substitution';end if;
 if not exists(select 1 from public.r5_oauth_claim(a,s,st)) or exists(select 1 from public.r5_oauth_claim(a,s,st)) then raise exception 'claim one-shot';end if;
 begin perform public.v4_telegram_login_finish_profile(a,s,st,'123','fixture',null,null,null);raise exception 'legacy finish allowed';exception when insufficient_privilege then null;end;
 if not public.r5_oauth_finish_profile(a,s,st,'123','fixture',null,null,null) then raise exception 'candidate finish';end if;
 select verified_at into r from public.r5_lookup_live_identity(a,s);
 if r is null then raise exception 'lookup';end if;
 begin update v4_channel_admin_private.r5_session_guard set closed_at=null where session_id=s;raise exception 'direct guard write allowed';exception when insufficient_privilege then null;end;
 begin perform public.v4_telegram_login_logout(a,s);raise exception 'legacy logout allowed';exception when insufficient_privilege then null;end;
 if public.r5_oauth_logout(a,s,'123',r-interval '1 microsecond') or not public.r5_oauth_logout(a,s,'123',r) or exists(select 1 from public.r5_lookup_live_identity(a,s)) then raise exception 'exact logout';end if;
 if not public.r5_oauth_start(other,other_session,st,repeat('B',43),repeat('C',43)) then raise exception 'second candidate start';end if;
end $test$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='00000000-0000-4000-8000-000000000084';
set local role service_role;
do $test$
begin
 if exists(select 1 from public.r5_oauth_claim('00000000-0000-4000-8000-000000000083','00000000-0000-4000-8000-000000000084',repeat('D',43))) then raise exception 'expired native claim';end if;
end $test$;
reset role;
do $test$
begin
 if not exists(select 1 from public.v4_telegram_login_challenges where session_id='00000000-0000-4000-8000-000000000084' and claimed_at is null) then raise exception 'expired claim consumed challenge';end if;
end $test$;
rollback;
select 'PASS actual service-role OAuth legacy and direct DML denial, narrow candidate lifecycle, exact logout and expired claim';
