begin;
-- Dedicated random 256-bit observer credential, stored only as a SHA-256 digest.
-- No customer, administrator, payment or settlement authority.
create table private.v4_offchain_listing_observer_policy(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 token_sha256 text check(token_sha256 is null or token_sha256 ~ '^[0-9a-f]{64}$'),
 check(not enabled or token_sha256 is not null)
);
alter table private.v4_offchain_listing_observer_policy enable row level security;
revoke all on private.v4_offchain_listing_observer_policy from public,anon,authenticated,service_role;
grant select on private.v4_offchain_listing_observer_policy to service_role;
insert into private.v4_offchain_listing_observer_policy(singleton,enabled) values(true,false);
-- The caller must already be service_role. Only the Edge worker submits a digest.
create function public.v4_offchain_listing_observer_admitted(p_digest text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce((select enabled and token_sha256 is not null and token_sha256=p_digest
 from private.v4_offchain_listing_observer_policy where singleton and p_digest ~ '^[0-9a-f]{64}$'),false)
$fn$;
revoke all on function public.v4_offchain_listing_observer_admitted(text) from public,anon,authenticated;
grant execute on function public.v4_offchain_listing_observer_admitted(text) to service_role;
commit;
