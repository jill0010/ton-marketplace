-- REVIEW ONLY. Disposable PostgreSQL fixture, never a production migration.
begin;
create role r5_native_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
create role r5_oauth_lifecycle_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
create role r5_wallet_lifecycle_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema auth,public,v4_channel_admin_private to r5_native_owner;
-- PostgreSQL row-locking SELECT requires UPDATE privilege on at least one
-- column. RLS permits locking an existing row but rejects every actual update.
alter table auth.sessions enable row level security;
grant select(id,user_id,not_after),update(not_after) on auth.sessions to r5_native_owner;
create policy r5_native_read on auth.sessions for select to r5_native_owner using(true);
create policy r5_native_lock_only on auth.sessions for update to r5_native_owner using(true) with check(false);
grant select(actor,session_id,telegram_id,verified_at,expires_at) on public.v4_telegram_identities to r5_native_owner;
create policy r5_native_identity_read on public.v4_telegram_identities for select to r5_native_owner using(true);
alter function v4_channel_admin_private.r5_auth_session_live(uuid,uuid) owner to r5_native_owner;
alter function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) owner to r5_native_owner;
alter function public.r5_lookup_live_identity(uuid,uuid) owner to r5_native_owner;

-- Separate OAuth lifecycle mutation from challenge-only owner. These are the
-- exact legacy invoker dependencies of start, finish_profile and logout.
grant usage on schema public,v4_channel_admin_private to r5_oauth_lifecycle_owner;
grant select,insert,update,delete on public.v4_telegram_login_challenges,public.v4_telegram_identities to r5_oauth_lifecycle_owner;
create policy r5_oauth_challenge_lifecycle on public.v4_telegram_login_challenges for all to r5_oauth_lifecycle_owner using(true) with check(true);
create policy r5_oauth_identity_lifecycle on public.v4_telegram_identities for all to r5_oauth_lifecycle_owner using(true) with check(true);
grant execute on function public.v4_telegram_login_start(uuid,uuid,text,text,text),public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text),public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text),public.v4_telegram_login_logout(uuid,uuid) to r5_oauth_lifecycle_owner;
grant execute on function v4_channel_admin_private.r5_auth_session_live(uuid,uuid) to r5_oauth_lifecycle_owner;
alter function public.r5_oauth_start(uuid,uuid,text,text,text) owner to r5_oauth_lifecycle_owner;
alter function public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text) owner to r5_oauth_lifecycle_owner;
alter function public.r5_oauth_logout(uuid,uuid,text,timestamptz) owner to r5_oauth_lifecycle_owner;

-- Wallet lifecycle owns no tables. Only the closure/revocation columns may
-- change; consumed proofs cannot be rewritten or deleted.
grant usage on schema public,v4_channel_admin_private to r5_wallet_lifecycle_owner;
grant select,insert on v4_channel_admin_private.r5_session_guard,public.v4_offchain_test_wallet_challenges,public.v4_offchain_test_wallet_proofs to r5_wallet_lifecycle_owner;
grant update(closed_at) on v4_channel_admin_private.r5_session_guard to r5_wallet_lifecycle_owner;
grant update(revoked_at) on public.v4_offchain_test_wallet_challenges to r5_wallet_lifecycle_owner;
create policy r5_wallet_guard_read on v4_channel_admin_private.r5_session_guard for select to r5_wallet_lifecycle_owner using(true);
create policy r5_wallet_guard_insert on v4_channel_admin_private.r5_session_guard for insert to r5_wallet_lifecycle_owner with check(closed_at is null);
create policy r5_wallet_guard_close on v4_channel_admin_private.r5_session_guard for update to r5_wallet_lifecycle_owner using(true) with check(closed_at is not null);
create policy r5_wallet_challenge_read on public.v4_offchain_test_wallet_challenges for select to r5_wallet_lifecycle_owner using(true);
create policy r5_wallet_challenge_insert on public.v4_offchain_test_wallet_challenges for insert to r5_wallet_lifecycle_owner with check(revoked_at is null);
create policy r5_wallet_challenge_revoke on public.v4_offchain_test_wallet_challenges for update to r5_wallet_lifecycle_owner using(true) with check(revoked_at is not null);
create policy r5_wallet_proof_read on public.v4_offchain_test_wallet_proofs for select to r5_wallet_lifecycle_owner using(true);
create policy r5_wallet_proof_insert on public.v4_offchain_test_wallet_proofs for insert to r5_wallet_lifecycle_owner with check(true);
grant execute on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) to r5_wallet_lifecycle_owner;
alter function v4_channel_admin_private.r5_lock_session(uuid,uuid,text,timestamptz) owner to r5_wallet_lifecycle_owner;
alter function public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz) security definer;
alter function public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz) owner to r5_wallet_lifecycle_owner;
alter function public.r5_wallet_session_state(uuid,uuid,text,timestamptz) owner to r5_wallet_lifecycle_owner;
alter function public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text) owner to r5_wallet_lifecycle_owner;
alter function public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) owner to r5_wallet_lifecycle_owner;
alter function public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text) owner to r5_wallet_lifecycle_owner;
alter function public.r5_close_wallet_session(uuid,uuid,text,timestamptz) owner to r5_wallet_lifecycle_owner;
alter function public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text) owner to r5_wallet_lifecycle_owner;
grant execute on function public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz),public.r5_close_wallet_session(uuid,uuid,text,timestamptz) to r5_oauth_lifecycle_owner;
-- Internal native and eligibility helpers are no longer directly callable by application roles.
revoke execute on function v4_channel_admin_private.r5_auth_session_live(uuid,uuid),v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
commit;
