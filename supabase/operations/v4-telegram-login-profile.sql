begin;
alter table public.v4_telegram_identities add column picture_url text
 check(picture_url is null or (length(picture_url)<=2048 and picture_url ~ '^https://cdn[0-9]*[.]telesco[.]pe/file/'));
create or replace function public.v4_telegram_login_finish(p_actor uuid,p_session uuid,p_state text,p_id text,p_subject text,p_username text,p_name text)
returns boolean language plpgsql set search_path='' as $$
begin
 delete from public.v4_telegram_login_challenges where actor=p_actor and session_id=p_session and state=p_state and expires_at>now() and claimed_at is not null;
 if not found then return false; end if;
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,display_name,expires_at)
 values(p_session,p_actor,p_id,p_subject,p_username,p_name,now()+interval '12 hours')
 on conflict(session_id) do update set actor=excluded.actor,telegram_id=excluded.telegram_id,subject=excluded.subject,username=excluded.username,display_name=excluded.display_name,picture_url=null,verified_at=now(),expires_at=excluded.expires_at;
 return true;
end $$;

create function public.v4_telegram_login_finish_profile(p_actor uuid,p_session uuid,p_state text,p_id text,p_subject text,p_username text,p_name text,p_picture text)
returns boolean language plpgsql set search_path='' as $$
begin
 if not public.v4_telegram_login_finish(p_actor,p_session,p_state,p_id,p_subject,p_username,p_name) then return false; end if;
 update public.v4_telegram_identities set picture_url=case when length(p_picture)<=2048 and p_picture ~ '^https://cdn[0-9]*[.]telesco[.]pe/file/' then p_picture else null end
 where actor=p_actor and session_id=p_session and telegram_id=p_id;
 return found;
end $$;
revoke all on function public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text) to service_role;
commit;
