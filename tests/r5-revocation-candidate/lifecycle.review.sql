-- REVIEW ONLY; synthetic fixture CI, not an executable production migration.
-- Serialize registration for an actor/session and close older revisions before opening a new one.
grant insert on v4_channel_admin_private.r5_session_guard to service_role;
create function public.r5_register_verified_wallet_session(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns boolean language plpgsql set search_path='' as $r5life$
declare g v4_channel_admin_private.r5_session_guard%rowtype; t timestamptz;
begin
 if p_actor is null or p_session is null or p_id is null or p_verified_at is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 if not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) then return false;end if;
 -- Lock prior guards in deterministic order, then their challenge rows.
 perform 1 from v4_channel_admin_private.r5_session_guard x where x.actor=p_actor and x.session_id=p_session order by x.revision,x.telegram_id for update;
 if not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) then return false;end if;
 -- Refuse stale or same-time competing identity revisions even if external adapter is faulty.
 if exists(select 1 from v4_channel_admin_private.r5_session_guard x where x.actor=p_actor and x.session_id=p_session and (x.revision>p_verified_at or (x.revision=p_verified_at and x.telegram_id<>p_id))) then return false;end if;
 select * into g from v4_channel_admin_private.r5_session_guard x where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at;
 if found then return g.closed_at is null;end if;
 t:=clock_timestamp();
 update v4_channel_admin_private.r5_session_guard x set closed_at=t where x.actor=p_actor and x.session_id=p_session and x.closed_at is null;
 update public.v4_offchain_test_wallet_challenges x set revoked_at=t where x.buyer_actor=p_actor and x.buyer_session=p_session and x.revoked_at is null;
 insert into v4_channel_admin_private.r5_session_guard(actor,session_id,telegram_id,revision) values(p_actor,p_session,p_id,p_verified_at);
 return true;
end $r5life$;
revoke all on function public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz) to service_role;
