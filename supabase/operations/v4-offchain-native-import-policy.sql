begin;
-- Non-secret deployment policy. Default closed; only database operator can enable.
create table if not exists private.v4_offchain_native_import_policy(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
alter table private.v4_offchain_native_import_policy enable row level security;
revoke all on private.v4_offchain_native_import_policy from public,anon,authenticated,service_role;
grant select on private.v4_offchain_native_import_policy to service_role;
insert into private.v4_offchain_native_import_policy(singleton,enabled) values(true,false) on conflict(singleton) do nothing;

create or replace function public.v4_offchain_native_import_enabled()
returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce((select enabled from private.v4_offchain_native_import_policy where singleton),false)
$fn$;
revoke all on function public.v4_offchain_native_import_enabled() from public,anon,authenticated;
grant execute on function public.v4_offchain_native_import_enabled() to service_role;

-- Existing Bot and native import RPC use the same gate; no second VPS rollout.
create or replace function public.v4_offchain_native_import_allowed(p_id text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select public.v4_offchain_native_import_enabled() and exists(
 select 1 from private.v4_offchain_wallet_accounts a
 join public.v4_telegram_identities t on t.telegram_id=a.telegram_id
 join private.wallet_identity_sessions s on s.auth_user_id=t.actor and s.wallet_identity_id=a.wallet_identity_id
 where a.telegram_id=p_id and t.expires_at>now() and s.proof_expires_at>now())
$fn$;
revoke all on function public.v4_offchain_native_import_allowed(text) from public,anon,authenticated;
grant execute on function public.v4_offchain_native_import_allowed(text) to service_role;
commit;
