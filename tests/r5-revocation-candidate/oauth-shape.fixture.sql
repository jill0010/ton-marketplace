-- CI only. Build the repo-shaped OAuth and auth-session fixtures; no real data.
-- Existing repository Telegram SQL files are applied separately by the workflow.
create schema auth;
create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
revoke all on schema auth from public,anon,authenticated,service_role;
-- Mirror the narrow existing private eligibility predicate in the repo.
create or replace function v4_channel_admin_private.eligibility_session_exists(a uuid,s uuid,i text,r timestamptz)
returns boolean language sql volatile security definer set search_path='' as $r5live$
 select exists(select 1 from auth.sessions x join public.v4_telegram_identities t on t.session_id=x.id and t.actor=x.user_id
 where x.id=s and x.user_id=a and (x.not_after is null or x.not_after>clock_timestamp())
 and t.telegram_id=i and t.verified_at=r and t.expires_at>clock_timestamp())
$r5live$;
revoke all on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) to service_role;
