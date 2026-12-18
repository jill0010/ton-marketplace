-- REVIEW ONLY. Disposable r5_lab; run with profile-scope.test.sql in one
-- psql session. The test rolls this whole candidate installation back.
begin;
do $guard$ begin
 if current_database()<>'r5_lab' or current_user<>'r5_lab' then raise exception 'not disposable r5 lab';end if;
end $guard$;
create role r5_profile_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
alter table public.v4_telegram_identities add column r5_avatar_claim_used_at timestamptz;
grant usage on schema public,v4_channel_admin_private to r5_profile_owner;
grant select(actor,session_id,telegram_id,username,display_name,picture_url,picture_data,verified_at,expires_at,avatar_checked_at,r5_avatar_claim_used_at),update(avatar_checked_at,picture_data,r5_avatar_claim_used_at) on public.v4_telegram_identities to r5_profile_owner;
create policy r5_profile_read on public.v4_telegram_identities for select to r5_profile_owner using(true);
create policy r5_profile_avatar on public.v4_telegram_identities for update to r5_profile_owner using(true) with check(true);
grant select(actor,session_id,telegram_id,revision,closed_at),update(closed_at) on v4_channel_admin_private.r5_session_guard to r5_profile_owner;
create policy r5_profile_guard_read on v4_channel_admin_private.r5_session_guard for select to r5_profile_owner using(true);
create policy r5_profile_guard_lock_only on v4_channel_admin_private.r5_session_guard for update to r5_profile_owner using(true) with check(false);
grant execute on function v4_channel_admin_private.r5_auth_session_live(uuid,uuid) to r5_profile_owner;
create function v4_channel_admin_private.r5_profile_lock(a uuid,s uuid,i text,r timestamptz) returns boolean
language plpgsql volatile security invoker set search_path='' as $fn$
begin
 if a is null or s is null or i is null or r is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a::text||':'||s::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(a,s) then return false;end if;
 perform 1 from v4_channel_admin_private.r5_session_guard g where g.actor=a and g.session_id=s and g.telegram_id=i and g.revision=r and g.closed_at is null for share;
 if not found then return false;end if;
 perform 1 from public.v4_telegram_identities t where t.actor=a and t.session_id=s and t.telegram_id=i and t.verified_at=r and t.expires_at>clock_timestamp() for share;
 return found and v4_channel_admin_private.r5_auth_session_live(a,s);
end $fn$;
revoke all on function v4_channel_admin_private.r5_profile_lock(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
alter function v4_channel_admin_private.r5_profile_lock(uuid,uuid,text,timestamptz) owner to r5_profile_owner;
create function public.r5_profile_lookup(p_actor uuid,p_session uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $fn$
declare i text;r timestamptz;v jsonb;
begin
 if p_actor is null or p_session is null then return null;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then return null;end if;
 select t.telegram_id,t.verified_at into i,r from public.v4_telegram_identities t where t.actor=p_actor and t.session_id=p_session;
 if not found or not v4_channel_admin_private.r5_profile_lock(p_actor,p_session,i,r) then return null;end if;
 select jsonb_build_object('telegram_id',t.telegram_id,'username',t.username,'display_name',t.display_name,'picture_url',t.picture_url,'picture_data',t.picture_data,'verified_at',t.verified_at,'expires_at',t.expires_at) into v
 from public.v4_telegram_identities t where t.actor=p_actor and t.session_id=p_session and t.telegram_id=i and t.verified_at=r and t.expires_at>clock_timestamp();
 return v;
end $fn$;
create function public.r5_avatar_claim(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz) returns timestamptz
language plpgsql volatile security definer set search_path='' as $fn$
declare ts timestamptz;
begin
 if not v4_channel_admin_private.r5_profile_lock(p_actor,p_session,p_id,p_verified_at) then return null;end if;
 ts:=clock_timestamp();
 update public.v4_telegram_identities t set avatar_checked_at=ts,r5_avatar_claim_used_at=null where t.actor=p_actor and t.session_id=p_session and t.telegram_id=p_id and t.verified_at=p_verified_at and t.expires_at>ts and (t.avatar_checked_at is null or t.avatar_checked_at<=ts-interval '60 seconds');
 if not found then return null;end if;
 return ts;
end $fn$;
create function public.r5_avatar_save(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_claim_at timestamptz,p_picture text) returns boolean
language plpgsql volatile security definer set search_path='' as $fn$
declare ts timestamptz;
begin
 if p_claim_at is null or p_picture is null or length(p_picture)>87407 or p_picture !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$' then return false;end if;
 if not v4_channel_admin_private.r5_profile_lock(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 ts:=clock_timestamp();
 update public.v4_telegram_identities t set picture_data=p_picture,r5_avatar_claim_used_at=ts where t.actor=p_actor and t.session_id=p_session and t.telegram_id=p_id and t.verified_at=p_verified_at and t.expires_at>ts and t.avatar_checked_at=p_claim_at and p_claim_at<=ts and p_claim_at>ts-interval '60 seconds' and t.r5_avatar_claim_used_at is null;
 return found;
end $fn$;
alter function public.r5_profile_lookup(uuid,uuid) owner to r5_profile_owner;
alter function public.r5_avatar_claim(uuid,uuid,text,timestamptz) owner to r5_profile_owner;
alter function public.r5_avatar_save(uuid,uuid,text,timestamptz,timestamptz,text) owner to r5_profile_owner;
revoke all on function public.r5_profile_lookup(uuid,uuid),public.r5_avatar_claim(uuid,uuid,text,timestamptz),public.r5_avatar_save(uuid,uuid,text,timestamptz,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.r5_profile_lookup(uuid,uuid),public.r5_avatar_claim(uuid,uuid,text,timestamptz),public.r5_avatar_save(uuid,uuid,text,timestamptz,timestamptz,text) to service_role;
