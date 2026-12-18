-- REVIEW ONLY. Applied after historical legacy ACL inventory and before final assembled tests.
-- No production schema changes. Only trusted service callback may invoke these narrow candidate wrappers.
begin;
create function public.r5_oauth_claim(p_actor uuid,p_session uuid,p_state text)
returns table(verifier text,nonce text)
language plpgsql security definer set search_path='' as $fn$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then return;end if;
 perform 1 from public.v4_telegram_login_challenges c where c.actor=p_actor and c.session_id=p_session and c.state=p_state and c.claimed_at is null for update;
 if not found or not exists(select 1 from public.v4_telegram_login_challenges c where c.actor=p_actor and c.session_id=p_session and c.state=p_state and c.claimed_at is null and c.expires_at>clock_timestamp()) then return;end if;
 return query select c.verifier,c.nonce from public.v4_telegram_login_claim(p_actor,p_session,p_state)c;
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then raise exception 'Session expired' using errcode='42501';end if;
end $fn$;
revoke all on function public.r5_oauth_claim(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.r5_oauth_claim(uuid,uuid,text) to service_role;
-- Existing reviewed wrappers run as the fixture owner, not via direct service DML.
alter function public.r5_lookup_live_identity(uuid,uuid) security definer;
alter function public.r5_oauth_start(uuid,uuid,text,text,text) security definer;
alter function public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text) security definer;
alter function public.r5_oauth_logout(uuid,uuid,text,timestamptz) security definer;
-- Preserve existing exact scope, guard and revocation predicates; only narrow
-- evidence RPCs may write guard/challenge/proof rows after lockdown.
alter function public.r5_wallet_session_state(uuid,uuid,text,timestamptz) security definer;
alter function public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text) security definer;
alter function public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) security definer;
alter function public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text) security definer;
alter function public.r5_close_wallet_session(uuid,uuid,text,timestamptz) security definer;
alter function public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text) security definer;
revoke all on function public.v4_telegram_login_start(uuid,uuid,text,text,text),public.v4_telegram_login_claim(uuid,uuid,text),public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text),public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text),public.v4_telegram_login_logout(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on public.v4_telegram_login_challenges,public.v4_telegram_identities from public,anon,authenticated,service_role;
revoke insert,update,delete,truncate on v4_channel_admin_private.r5_session_guard,public.v4_offchain_test_wallet_challenges,public.v4_offchain_test_wallet_proofs from public,anon,authenticated,service_role;
revoke execute on function public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz),v4_channel_admin_private.r5_lock_session(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
commit;
