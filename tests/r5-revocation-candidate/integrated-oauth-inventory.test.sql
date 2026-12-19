-- Disposable integrated lab only. Inventory before closure; NOT a claim
-- that all function consumers are migrated. Expose names, not row contents.
do $inventory$
declare n integer; f record;
begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where s.nspname in ('public','v4_channel_admin_private','v4_ops_private') and p.prokind='f'
 and p.prosrc ~* '(v4_telegram_identities|v4_telegram_login_challenges|eligibility_session_exists)'
 and has_function_privilege('service_role',p.oid,'EXECUTE') and not p.prosecdef;
 if n=0 then raise exception 'expected legacy invoker dependencies missing';end if;
 for f in select p.oid::regprocedure::text as signature from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where s.nspname in ('public','v4_channel_admin_private','v4_ops_private') and p.prokind='f'
 and p.prosrc ~* '(v4_telegram_identities|v4_telegram_login_challenges|eligibility_session_exists)'
 and has_function_privilege('service_role',p.oid,'EXECUTE') and not p.prosecdef order by 1
 loop raise notice 'REVIEW legacy service invoker dependency: %',f.signature;end loop;
 raise notice 'PASS legacy service invoker inventory: % functions; migration still required',n;
end $inventory$;

-- psql runner captures stdout; emit the actual signatures, not only NOTICE
-- messages on stderr. No row data or secret material.
select 'REVIEW legacy service invoker dependency: '||p.oid::regprocedure::text
from pg_proc p join pg_namespace s on s.oid=p.pronamespace
where s.nspname in ('public','v4_channel_admin_private','v4_ops_private') and p.prokind='f'
and p.prosrc ~* '(v4_telegram_identities|v4_telegram_login_challenges|eligibility_session_exists)'
and has_function_privilege('service_role',p.oid,'EXECUTE') and not p.prosecdef
order by 1;
