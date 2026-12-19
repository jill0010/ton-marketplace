-- Disposable assembled lab only; exact original reviewed profile installation
-- was committed before this transaction. All fixture writes roll back.
begin;
do $acl$ declare f text;r text;begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 foreach f in array array['public.r5_profile_lookup(uuid,uuid)','public.r5_avatar_claim(uuid,uuid,text,timestamptz)','public.r5_avatar_save(uuid,uuid,text,timestamptz,timestamptz,text)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'persistent profile ACL mismatch % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure(f) and p.prosecdef and p.proconfig @> array['search_path=""'] and o.rolname='r5_profile_owner' and not (o.rolcanlogin or o.rolbypassrls or o.rolsuper or o.rolinherit or o.rolcreaterole or o.rolcreatedb or o.rolreplication) and not exists(select 1 from pg_auth_members m where m.roleid=o.oid or m.member=o.oid)) then raise exception 'unsafe persistent profile owner';end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or (x.grantee<>p.proowner and x.is_grantable))) then raise exception 'unexpected profile grant';end if;
 end loop;
 if has_any_column_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then raise exception 'identity privilege reopened';end if;
end $acl$;
set local role v4_offchain_candidate_operator;
do $deny$ begin
 begin perform public.r5_profile_lookup(null,null);raise exception 'operator profile allowed';exception when insufficient_privilege then null;end;
 begin perform public.r5_avatar_claim(null,null,null,null);raise exception 'operator avatar claim allowed';exception when insufficient_privilege then null;end;
 begin perform public.r5_avatar_save(null,null,null,null,null,null);raise exception 'operator avatar save allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
rollback;
select 'PASS R6.2-A persistent profile exact ACL, restricted owner and actual operator denials';
