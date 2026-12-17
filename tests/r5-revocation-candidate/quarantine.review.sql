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
revoke execute on function public.r5_wallet_session_state(uuid,uuid,text,timestamptz) from service_role;
-- Source-shaped wrapper is optional in earlier fixture stages.
do $r5stop$
begin
 if to_regprocedure('public.r5_oauth_start(uuid,uuid,text,text,text)') is not null then
  revoke execute on function public.r5_oauth_start(uuid,uuid,text,text,text),public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text),public.r5_oauth_logout(uuid,uuid,text,timestamptz),public.r5_lookup_live_identity(uuid,uuid) from service_role;
  if to_regprocedure('public.r5_oauth_claim(uuid,uuid,text)') is not null then
   revoke execute on function public.r5_oauth_claim(uuid,uuid,text) from service_role;
  end if;
 end if;
 if to_regprocedure('r5_asset_order_review.admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text)') is not null then
  revoke execute on function r5_asset_order_review.admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text),r5_asset_order_review.admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text) from service_role;
 end if;
end $r5stop$;
commit;
