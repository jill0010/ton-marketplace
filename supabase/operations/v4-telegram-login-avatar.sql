begin;
alter table public.v4_telegram_identities add column picture_data text
 check(picture_data is null or (length(picture_data)<=87407 and picture_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')),
 add column avatar_checked_at timestamptz;
create or replace function public.v4_telegram_login_finish(p_actor uuid,p_session uuid,p_state text,p_id text,p_subject text,p_username text,p_name text)
returns boolean language plpgsql set search_path='' as $$
begin
 delete from public.v4_telegram_login_challenges where actor=p_actor and session_id=p_session and state=p_state and expires_at>now() and claimed_at is not null;
 if not found then return false; end if;
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,display_name,expires_at)
 values(p_session,p_actor,p_id,p_subject,p_username,p_name,now()+interval '12 hours')
 on conflict(session_id) do update set actor=excluded.actor,telegram_id=excluded.telegram_id,subject=excluded.subject,username=excluded.username,display_name=excluded.display_name,picture_url=null,picture_data=null,avatar_checked_at=null,verified_at=now(),expires_at=excluded.expires_at;
 return true;
end $$;


commit;
