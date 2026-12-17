-- REVIEW ONLY: forward-only emergency quarantine. Do not remove tombstones or restore old permissive consume.
-- Operational preconditions: stop candidate traffic, disable all flags, drain in-flight calls,
-- confirm project identity, backup, review other consumers, and obtain separate operator approval.
begin;
lock table v4_channel_admin_private.r5_session_guard in access exclusive mode;
lock table public.v4_offchain_test_wallet_challenges in access exclusive mode;
update v4_channel_admin_private.r5_session_guard set closed_at=clock_timestamp() where closed_at is null;
update public.v4_offchain_test_wallet_challenges set revoked_at=clock_timestamp() where revoked_at is null;
revoke execute on function public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz) from service_role;
revoke execute on function public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text) from service_role;
revoke execute on function public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) from service_role;
revoke execute on function public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text) from service_role;
revoke execute on function public.r5_close_wallet_session(uuid,uuid,text,timestamptz) from service_role;
revoke execute on function public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text) from service_role;
revoke insert,update on v4_channel_admin_private.r5_session_guard from service_role;
commit;
