-- Same transaction as profile-scope.review.sql; synthetic IDs only.
insert into auth.sessions(id,user_id) values
 ('f3000000-0000-4000-8000-000000000011','f3000000-0000-4000-8000-000000000021'),
 ('f3000000-0000-4000-8000-000000000012','f3000000-0000-4000-8000-000000000022');
do $acl$ declare f text;r text;begin
 foreach f in array array['public.r5_profile_lookup(uuid,uuid)','public.r5_avatar_claim(uuid,uuid,text,timestamptz)','public.r5_avatar_save(uuid,uuid,text,timestamptz,timestamptz,text)'] loop
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'profile ACL mismatch % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure(f) and p.prosecdef and p.proconfig @> array['search_path=""'] and o.rolname='r5_profile_owner' and not o.rolcanlogin and not o.rolbypassrls and not o.rolsuper) then raise exception 'unsafe profile owner';end if;
 end loop;
 if has_column_privilege('r5_profile_owner','public.v4_telegram_identities','verified_at','UPDATE') or has_table_privilege('r5_profile_owner','public.v4_telegram_identities','INSERT,DELETE,TRUNCATE') then raise exception 'profile owner identity write leaked';end if;
end $acl$;
set local role service_role;
do $scope$ declare
 a uuid:='f3000000-0000-4000-8000-000000000021';s uuid:='f3000000-0000-4000-8000-000000000011';
 b uuid:='f3000000-0000-4000-8000-000000000022';z uuid:='f3000000-0000-4000-8000-000000000012';r timestamptz;c timestamptz;v jsonb;st text:=repeat('Q',43);photo text:='data:image/jpeg;base64,AAAA';
begin
 if not public.r5_oauth_start(a,s,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,s,st)) or not public.r5_oauth_finish_profile(a,s,st,'990301','fixture-profile','fixtureuser','Fixture',null) then raise exception 'profile OAuth fixture failed';end if;
 v:=public.r5_profile_lookup(a,s);r:=(v->>'verified_at')::timestamptz;
 if v->>'telegram_id' is distinct from '990301' or r is null or v ? 'subject' or v ? 'actor' or v ? 'session_id' then raise exception 'profile projection';end if;
 if public.r5_profile_lookup(b,s) is not null or public.r5_profile_lookup(a,z) is not null then raise exception 'foreign profile';end if;
 if public.r5_avatar_claim(a,s,'990301',r-interval '1 microsecond') is not null or public.r5_avatar_claim(b,s,'990301',r) is not null then raise exception 'stale or foreign avatar claim';end if;
 c:=public.r5_avatar_claim(a,s,'990301',r);
 if c is null or public.r5_avatar_claim(a,s,'990301',r) is not null then raise exception 'avatar cooldown';end if;
 if public.r5_avatar_save(a,s,'990301',r,c-interval '1 microsecond',photo) or public.r5_avatar_save(a,s,'990301',r,c,'bad') or public.r5_avatar_save(b,s,'990301',r,c,photo) then raise exception 'invalid avatar save';end if;
 if not public.r5_avatar_save(a,s,'990301',r,c,photo) or public.r5_avatar_save(a,s,'990301',r,c,photo) then raise exception 'avatar one-shot';end if;
 if public.r5_profile_lookup(a,s)->>'picture_data' is distinct from photo then raise exception 'profile avatar not saved';end if;
 if not public.r5_oauth_logout(a,s,'990301',r) or public.r5_profile_lookup(a,s) is not null or public.r5_avatar_claim(a,s,'990301',r) is not null then raise exception 'logout did not close profile';end if;
 begin update public.v4_telegram_identities set picture_data=null where false;raise exception 'direct avatar DML allowed';exception when insufficient_privilege then null;end;
 if not public.r5_oauth_start(b,z,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,z,st)) or not public.r5_oauth_finish_profile(b,z,st,'990302','fixture-profile-two',null,null,null) then raise exception 'expiry fixture';end if;
end $scope$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f3000000-0000-4000-8000-000000000012';
set local role service_role;
do $expiry$ begin
 if public.r5_profile_lookup('f3000000-0000-4000-8000-000000000022','f3000000-0000-4000-8000-000000000012') is not null then raise exception 'expired native profile';end if;
end $expiry$;
reset role;
rollback;
select 'PASS actual profile source columns, restricted owner, exact revision, avatar cooldown and one-shot claim, foreign actor/session, logout, expiry and rollback';
