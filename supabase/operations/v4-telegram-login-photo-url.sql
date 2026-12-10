begin;
alter table public.v4_telegram_identities drop constraint v4_telegram_identities_picture_url_check;
alter table public.v4_telegram_identities add constraint v4_telegram_identities_picture_url_check
 check(picture_url is null or (length(picture_url)<=2048 and picture_url ~ '^https://(cdn[0-9]*[.](telesco[.]pe|telegram-cdn[.]org)/file/[^#]+|t[.]me/i/userpic/[0-9]{1,4}/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp))$'));
create or replace function public.v4_telegram_login_finish_profile(p_actor uuid,p_session uuid,p_state text,p_id text,p_subject text,p_username text,p_name text,p_picture text)
returns boolean language plpgsql set search_path='' as $$
begin
 if not public.v4_telegram_login_finish(p_actor,p_session,p_state,p_id,p_subject,p_username,p_name) then return false; end if;
 update public.v4_telegram_identities set picture_url=case when length(p_picture)<=2048 and p_picture ~ '^https://(cdn[0-9]*[.](telesco[.]pe|telegram-cdn[.]org)/file/[^#]+|t[.]me/i/userpic/[0-9]{1,4}/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)) then p_picture else null end
 where actor=p_actor and session_id=p_session and telegram_id=p_id;
 return found;
end $$;
 then p_picture else null end
 where actor=p_actor and session_id=p_session and telegram_id=p_id;
 return found;
end $$;

commit;
