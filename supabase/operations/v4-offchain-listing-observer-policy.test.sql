begin;
do $f$ begin
 if not (select relrowsecurity from pg_class where oid='private.v4_offchain_listing_observer_policy'::regclass) then raise exception 'missing RLS';end if;
 if has_table_privilege('anon','private.v4_offchain_listing_observer_policy','SELECT') or has_table_privilege('authenticated','private.v4_offchain_listing_observer_policy','SELECT') or has_table_privilege('service_role','private.v4_offchain_listing_observer_policy','UPDATE') or has_function_privilege('anon','public.v4_offchain_listing_observer_admitted(text)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_listing_observer_admitted(text)','EXECUTE') then raise exception 'observer policy privilege';end if;
end $f$;
set local role service_role;
do $f$ begin
 if public.v4_offchain_listing_observer_admitted(repeat('a',64)) is distinct from false then raise exception 'default admitted';end if;
end $f$;
reset role;
update private.v4_offchain_listing_observer_policy set token_sha256=repeat('a',64),enabled=true where singleton;
set local role service_role;
do $f$ begin
 if public.v4_offchain_listing_observer_admitted(repeat('a',64)) is distinct from true then raise exception 'correct digest denied';end if;
 if public.v4_offchain_listing_observer_admitted(repeat('b',64)) is distinct from false or public.v4_offchain_listing_observer_admitted(null) is distinct from false or public.v4_offchain_listing_observer_admitted('bad') is distinct from false then raise exception 'invalid credential admitted';end if;
end $f$;
reset role;
update private.v4_offchain_listing_observer_policy set token_sha256=repeat('b',64) where singleton;
set local role service_role;
do $f$ begin
 if public.v4_offchain_listing_observer_admitted(repeat('a',64)) or not public.v4_offchain_listing_observer_admitted(repeat('b',64)) then raise exception 'rotation failed';end if;
end $f$;
reset role;
update private.v4_offchain_listing_observer_policy set enabled=false where singleton;
set local role service_role;
do $f$ begin
 if public.v4_offchain_listing_observer_admitted(repeat('b',64)) then raise exception 'disable failed';end if;
end $f$;
rollback;
