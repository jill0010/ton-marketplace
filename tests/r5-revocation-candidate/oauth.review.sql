-- REVIEW ONLY: source-shaped OAuth lifecycle wrapper; only trusted service callers.
-- Existing state/PKCE/nonce and OIDC signature validation must run in server callback.
-- This file does not implement token exchange, nonce validation or actual OAuth.
create function v4_channel_admin_private.r5_auth_session_live(a uuid,s uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $r5auth$
begin
 if a is null or s is null then return false;end if;
 perform 1 from auth.sessions x where x.id=s and x.user_id=a for share;
 if not found then return false;end if;
 return exists(select 1 from auth.sessions x where x.id=s and x.user_id=a and (x.not_after is null or x.not_after>clock_timestamp()));
end $r5auth$;
revoke all on function v4_channel_admin_private.r5_auth_session_live(uuid,uuid) from public,anon,authenticated;
grant execute on function v4_channel_admin_private.r5_auth_session_live(uuid,uuid) to service_role;

create function public.r5_lookup_live_identity(p_actor uuid,p_session uuid)
returns table(actor uuid,session_id uuid,telegram_id text,verified_at timestamptz,expires_at timestamptz,live boolean)
language sql volatile security invoker set search_path='' as $r5lookup$
 select t.actor,t.session_id,t.telegram_id,t.verified_at,t.expires_at,true
 from public.v4_telegram_identities t
 where t.actor=p_actor and t.session_id=p_session and
 v4_channel_admin_private.eligibility_session_exists(t.actor,t.session_id,t.telegram_id,t.verified_at)
$r5lookup$;

create function public.r5_oauth_start(p_actor uuid,p_session uuid,p_state text,p_verifier text,p_nonce text)
returns boolean language plpgsql set search_path='' as $r5start$
declare ok boolean;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then return false;end if;
 ok:=public.v4_telegram_login_start(p_actor,p_session,p_state,p_verifier,p_nonce);
 if ok and not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then raise exception 'Session expired' using errcode='42501';end if;
 return ok;
end $r5start$;
create function public.r5_oauth_finish_profile(p_actor uuid,p_session uuid,p_state text,p_id text,p_subject text,p_username text,p_name text,p_picture text)
returns boolean language plpgsql set search_path='' as $r5finish$
declare i public.v4_telegram_identities%rowtype;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then return false;end if;
 if not public.v4_telegram_login_finish_profile(p_actor,p_session,p_state,p_id,p_subject,p_username,p_name,p_picture) then return false;end if;
 select * into i from public.v4_telegram_identities t where t.actor=p_actor and t.session_id=p_session and t.telegram_id=p_id;
 if not found or not public.r5_register_verified_wallet_session(i.actor,i.session_id,i.telegram_id,i.verified_at) then
 raise exception 'R5 identity guard registration failed';end if;
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then raise exception 'Session expired' using errcode='42501';end if;
 return true;
end $r5finish$;
-- Logout is compare-and-delete by exact identity revision, including OAuth challenge cleanup.
create function public.r5_oauth_logout(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns boolean language plpgsql set search_path='' as $r5logout$
declare i public.v4_telegram_identities%rowtype;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 select * into i from public.v4_telegram_identities t where t.actor=p_actor and t.session_id=p_session;
 if not found or i.telegram_id is distinct from p_id or i.verified_at is distinct from p_verified_at then return false;end if;
 if not public.r5_close_wallet_session(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 perform public.v4_telegram_login_logout(p_actor,p_session);
 return true;
end $r5logout$;
revoke all on function public.r5_lookup_live_identity(uuid,uuid),public.r5_oauth_start(uuid,uuid,text,text,text),public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text),public.r5_oauth_logout(uuid,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.r5_lookup_live_identity(uuid,uuid),public.r5_oauth_start(uuid,uuid,text,text,text),public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text),public.r5_oauth_logout(uuid,uuid,text,timestamptz) to service_role;
