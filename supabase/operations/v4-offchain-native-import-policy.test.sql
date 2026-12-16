begin;
do $fn$ begin
 if not exists(select 1 from pg_class where oid='private.v4_offchain_native_import_policy'::regclass and relrowsecurity) then raise exception 'missing RLS';end if;
 if has_table_privilege('service_role','private.v4_offchain_native_import_policy','UPDATE') or has_table_privilege('anon','private.v4_offchain_native_import_policy','SELECT') or has_table_privilege('authenticated','private.v4_offchain_native_import_policy','SELECT') or has_function_privilege('anon','public.v4_offchain_native_import_enabled()','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_native_import_enabled()','EXECUTE') then raise exception 'policy privilege';end if;
end $fn$;
set local role service_role;
do $fn$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); t timestamptz:=clock_timestamp();
begin
 insert into private.wallet_identities values(w,'-239','0:'||repeat('c',64));
 insert into private.wallet_identity_sessions values(a,w,t+interval '1 hour');
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,verified_at,expires_at) values(s,a,'987650020001','native-policy',t,t+interval '1 hour');
 if not public.v4_offchain_link_account(a,s,'987650020001',t,'0:'||repeat('c',64)) then raise exception 'link failed';end if;
 if public.v4_offchain_native_import_enabled() or public.v4_offchain_native_import_allowed('987650020001') then raise exception 'default gate open';end if;
 if public.v4_offchain_native_import('987650020001','-987650020001','supergroup','policygroup','Fixture')<>'not_linked' then raise exception 'disabled import admitted';end if;
end $fn$;
reset role;
update private.v4_offchain_native_import_policy set enabled=true where singleton;
set local role service_role;
do $fn$ begin
 if not public.v4_offchain_native_import_enabled() or not public.v4_offchain_native_import_allowed('987650020001') then raise exception 'enabled gate failed';end if;
 if public.v4_offchain_native_import_allowed('987650020002') then raise exception 'unlinked admitted';end if;
 if public.v4_offchain_native_import('987650020001','-987650020001','supergroup','policygroup','Fixture')<>'imported' then raise exception 'enabled import failed';end if;
end $fn$;
reset role;
update private.v4_offchain_native_import_policy set enabled=false where singleton;
set local role service_role;
do $fn$ begin
 if public.v4_offchain_native_import_allowed('987650020001') or public.v4_offchain_native_import('987650020001','-987650020002','channel','policychannel','Fixture')<>'not_linked' then raise exception 'disable failed';end if;
end $fn$;
rollback;
