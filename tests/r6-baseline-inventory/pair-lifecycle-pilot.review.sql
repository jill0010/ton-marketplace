-- REVIEW ONLY: isolated assembled lab, C scope (no earlier archive edits).
begin;
set local search_path=pg_catalog;
do $guard$ declare f text;h text;begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 for f,h in select * from (values
 ('public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text)','ca5006626c8115937e60efa26c10695c'),
 ('v4_channel_admin_private.r6_recent_recipient(uuid,uuid,text,timestamptz,text,text,jsonb)','c7e4409195dc37625561d80fde8c3489'),
 ('public.r5_close_wallet_session(uuid,uuid,text,timestamptz)','4c4e215cc69d0553b75d1b1fe51b961f'),
 ('public.v4_offchain_lock_testnet_pilot(uuid,uuid,text,timestamptz,text,uuid,text)','0159347dea332546e742850a1b2f0648')
 ) v(f,h) loop
 if to_regprocedure(f) is null or md5(pg_get_functiondef(to_regprocedure(f))) is distinct from h then raise exception 'C lifecycle installed source drift %',f;end if;
 end loop;
 if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid='v4_channel_admin_private.r5_lock_session(uuid,uuid,text,timestamptz)'::regprocedure and not p.prosecdef and o.rolname='r5_wallet_lifecycle_owner' and p.proconfig @> array['search_path=""'] and position('for update' in p.prosrc)>0 and position('eligibility_session_exists' in p.prosrc)>0) then raise exception 'C existing lock helper shape drift';end if;
 if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner
 where p.oid='public.r5_wallet_session_state(uuid,uuid,text,timestamptz)'::regprocedure and p.prosecdef and o.rolname='r5_wallet_lifecycle_owner'
 and p.proconfig @> array['search_path=""'] and p.prosrc=$accepted_state$
declare g v4_channel_admin_private.r5_session_guard%rowtype; t timestamptz;
begin
 select * into g from v4_channel_admin_private.r5_session_guard x
 where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at for update;
 if not found or not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) then return 'unavailable';end if;
 if g.closed_at is not null then return 'closed';end if;
 t:=clock_timestamp();
 if exists(select 1 from public.v4_offchain_test_wallet_challenges c left join public.v4_offchain_test_wallet_proofs p on p.payload=c.payload
 where c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at
 and c.revoked_at is null and (c.expires_at>t or p.expires_at>t)) then return 'pending';end if;
 return 'ready';
end $accepted_state$) then raise exception 'C wallet state accepted source drift';end if;
 if md5(pg_get_functiondef('public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)'::regprocedure)) is distinct from '924750b911c1821eeb056ca77254e280' then raise exception 'C actual issue entry source drift';end if;
end $guard$;
-- Only the existing restricted wallet owner may invoke the lock-only native
-- session checker. No grant to service_role and no new table access.
grant execute on function v4_channel_admin_private.r5_auth_session_live(uuid,uuid) to r5_wallet_lifecycle_owner;
create or replace function public.r5_oauth_finish_profile(p_actor uuid,p_session uuid,p_state text,p_id text,p_subject text,p_username text,p_name text,p_picture text)
returns boolean language plpgsql security definer set search_path='' as $r5finish$
declare i public.v4_telegram_identities%rowtype;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then return false;end if;
 -- Serialize newly observed identities for the target numeric Telegram ID.
 -- Native actor/session lock is always taken first.
 if p_id is null or p_id !~ '^[1-9][0-9]{0,19}$' then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41970));
 if not public.v4_telegram_login_finish_profile(p_actor,p_session,p_state,p_id,p_subject,p_username,p_name,p_picture) then return false;end if;
 select * into i from public.v4_telegram_identities t where t.actor=p_actor and t.session_id=p_session and t.telegram_id=p_id;
 if not found or not public.r5_register_verified_wallet_session(i.actor,i.session_id,i.telegram_id,i.verified_at) then
 raise exception 'R5 identity guard registration failed';end if;
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then raise exception 'Session expired' using errcode='42501';end if;
 return true;
end $r5finish$;
create or replace function v4_channel_admin_private.r6_recent_recipient(a uuid,s uuid,i text,r timestamptz,ri text,ru text,expected jsonb)
returns table(session_id uuid,verified_at timestamptz) language plpgsql volatile security definer set search_path='' as $fn$
declare cur record; chosen record; ka bigint; kb bigint; pass integer;
begin
 if a is null or s is null or i is null or r is null or ri is null or ru is null then return;end if;
 for pass in 1..2 loop
  select t.actor,t.session_id,t.verified_at into cur
  from public.v4_telegram_identities t
  where t.telegram_id=ri and t.expires_at>clock_timestamp()
   and t.verified_at between clock_timestamp()-interval '5 minutes' and clock_timestamp()
   and lower(t.username)=ru
   and v4_channel_admin_private.eligibility_session_exists(t.actor,t.session_id,t.telegram_id,t.verified_at)
   and exists(select 1 from v4_channel_admin_private.r5_session_guard g where g.actor=t.actor and g.session_id=t.session_id and g.telegram_id=t.telegram_id and g.revision=t.verified_at and g.closed_at is null)
   and (ri<>i or (t.actor=a and t.session_id=s))
  order by t.verified_at desc,t.session_id limit 1;
  if not found then return;end if;
  if expected is not null and (expected->'recipient_session' is distinct from to_jsonb(cur.session_id) or expected->'recipient_verified_at' is distinct from to_jsonb(cur.verified_at)) then return;end if;
  if exists(select 1 from public.v4_telegram_identities t where t.telegram_id=ri and t.expires_at>clock_timestamp()
   and t.verified_at>=clock_timestamp()-interval '5 minutes' and lower(t.username) is distinct from ru) then return;end if;
  if pass=1 then
   chosen:=cur;
   ka:=pg_catalog.hashtextextended(a::text||':'||s::text,0);
   kb:=pg_catalog.hashtextextended(chosen.actor::text||':'||chosen.session_id::text,0);
   perform pg_catalog.pg_advisory_xact_lock(least(ka,kb));
   if ka<>kb then perform pg_catalog.pg_advisory_xact_lock(greatest(ka,kb));end if;
   -- A different session can publish the same Telegram ID. If its callback
   -- is already in progress, fail closed rather than wait while holding
   -- native locks. Otherwise hold the recipient publication gate through commit.
   if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(ri,41970)) then return;end if;
   if not v4_channel_admin_private.r5_business_identity_live(a,s,i,r)
    or not v4_channel_admin_private.r5_business_identity_live(chosen.actor,chosen.session_id,ri,chosen.verified_at) then return;end if;
  elsif cur.actor is distinct from chosen.actor or cur.session_id is distinct from chosen.session_id or cur.verified_at is distinct from chosen.verified_at then return;
  end if;
 end loop;
 if not v4_channel_admin_private.r5_business_identity_live(a,s,i,r)
  or not v4_channel_admin_private.r5_business_identity_live(chosen.actor,chosen.session_id,ri,chosen.verified_at) then return;end if;
 return query select chosen.session_id,chosen.verified_at;
end $fn$;
create or replace function v4_channel_admin_private.r5_lock_session(a uuid,s uuid,i text,r timestamptz)
returns boolean language plpgsql set search_path='' as $r5$
declare g v4_channel_admin_private.r5_session_guard%rowtype;
begin
 if a is null or s is null or i is null or r is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a::text||':'||s::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(a,s) then return false;end if;
 select * into g from v4_channel_admin_private.r5_session_guard x where x.actor=a and x.session_id=s and x.telegram_id=i and x.revision=r for update;
 if not found or g.closed_at is not null then return false;end if;
 return coalesce(v4_channel_admin_private.eligibility_session_exists(a,s,i,r),false);
end $r5$;
create or replace function public.r5_wallet_session_state(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns text language plpgsql security definer set search_path='' as $r5state$
declare g v4_channel_admin_private.r5_session_guard%rowtype; t timestamptz;
begin
 -- Actual issue entry uses this state function, not r5_lock_session.
 -- Take exactly the same native advisory lock before auth and guard rows.
 if p_actor is null or p_session is null or p_id is null or p_verified_at is null then return 'unavailable';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(p_actor,p_session) then return 'unavailable';end if;
 select * into g from v4_channel_admin_private.r5_session_guard x
 where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at for update;
 if not found or not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) then return 'unavailable';end if;
 if g.closed_at is not null then return 'closed';end if;
 t:=clock_timestamp();
 if exists(select 1 from public.v4_offchain_test_wallet_challenges c left join public.v4_offchain_test_wallet_proofs p on p.payload=c.payload
 where c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at
 and c.revoked_at is null and (c.expires_at>t or p.expires_at>t)) then return 'pending';end if;
 return 'ready';
end $r5state$;
create or replace function public.r5_close_wallet_session(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns boolean language plpgsql security definer set search_path='' as $r5$
declare g v4_channel_admin_private.r5_session_guard%rowtype; t timestamptz; native_live boolean;
begin
 if p_actor is null or p_session is null or p_id is null or p_verified_at is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_actor::text||':'||p_session::text,0));
 native_live:=v4_channel_admin_private.r5_auth_session_live(p_actor,p_session);
 select * into g from v4_channel_admin_private.r5_session_guard x where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at for update;
 if not found then return false;end if;
 if g.closed_at is not null then return true;end if;
 if not native_live or not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) then return false;end if;
 t:=clock_timestamp();
 update v4_channel_admin_private.r5_session_guard x set closed_at=t where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at;
 update public.v4_offchain_test_wallet_challenges x set revoked_at=t where x.buyer_actor=p_actor and x.buyer_session=p_session and x.buyer_id=p_id and x.buyer_verified_at=p_verified_at and x.revoked_at is null;
 return true;
end $r5$;
create or replace function public.v4_offchain_lock_testnet_pilot(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text,p_revision uuid,p_recipient text)
returns uuid language plpgsql volatile security invoker set search_path='' as $fn$
declare c public.v4_offchain_channels%rowtype; p public.v4_offchain_testnet_pilot%rowtype; before_p public.v4_offchain_testnet_pilot%rowtype; o public.v4_offchain_orders%rowtype; seen record;
begin
 select * into before_p from public.v4_offchain_testnet_pilot where chat_id=p_chat and buyer_id=p_id and recipient_username=p_recipient;
 if not found then raise exception 'No approved pilot';end if;
 select * into seen from v4_channel_admin_private.r6_recent_recipient(p_actor,p_session,p_id,p_verified_at,before_p.recipient_id,before_p.recipient_username,null);
 if not found then raise exception 'Pilot identity changed' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41965));
 select * into c from public.v4_offchain_channels where chat_id=p_chat for update;
 if not found or c.state not in ('draft','delisted') or c.revision is distinct from p_revision then raise exception 'Channel changed';end if;
 -- Never create a new unpaid exclusive pilot order.
 if before_p.order_id is null then raise exception 'OFFCHAIN_RESERVATIONS_DISABLED' using errcode='42501';end if;
 select * into o from public.v4_offchain_orders where id=before_p.order_id and chat_id=p_chat for update;
 if not found then raise exception 'Pilot order changed';end if;
 select * into p from public.v4_offchain_testnet_pilot where chat_id=p_chat for share;
 if not found or p is distinct from before_p or p.network_global_id<>-3 or p.seller_id<>c.seller_telegram_id or p.recipient_username is distinct from p_recipient
 or o.state<>'pilot_locked' or o.buyer_telegram_id is distinct from p_id or o.seller_telegram_id is distinct from p.seller_id or o.recipient_telegram_id is distinct from p.recipient_id
 or o.recipient_username is distinct from p.recipient_username or o.buyer_wallet is distinct from p.buyer_wallet or o.seller_wallet is distinct from p.seller_wallet or o.price_nano is distinct from p.price_nano or o.username is distinct from c.username then raise exception 'Pilot order changed';end if;
 if not exists(select 1 from v4_channel_admin_private.r6_recent_recipient(p_actor,p_session,p_id,p_verified_at,p.recipient_id,p.recipient_username,jsonb_build_object('recipient_session',seen.session_id,'recipient_verified_at',seen.verified_at))) then raise exception 'Pilot identity changed' using errcode='42501';end if;
 return o.id;
end $fn$;
do $acl$ declare f text;r text;begin
 foreach f in array array['public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text)','v4_channel_admin_private.r6_recent_recipient(uuid,uuid,text,timestamptz,text,text,jsonb)','public.r5_close_wallet_session(uuid,uuid,text,timestamptz)','public.v4_offchain_lock_testnet_pilot(uuid,uuid,text,timestamptz,text,uuid,text)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'C lifecycle ACL drift % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure(f) and p.proconfig @> array['search_path=""'] and ((p.proname='v4_offchain_lock_testnet_pilot' and not p.prosecdef and o.rolname='r5_lab') or (p.proname='r6_recent_recipient' and p.prosecdef and o.rolname='r5_native_owner') or (p.proname='r5_oauth_finish_profile' and p.prosecdef and o.rolname='r5_oauth_lifecycle_owner') or (p.proname='r5_close_wallet_session' and p.prosecdef and o.rolname='r5_wallet_lifecycle_owner'))) then raise exception 'C lifecycle owner/mode drift %',f;end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role'),case when p.proname='r5_close_wallet_session' then (select oid from pg_roles where rolname='r5_oauth_lifecycle_owner') else p.proowner end) or x.is_grantable)) then raise exception 'C lifecycle unsafe ACL %',f;end if;
 end loop;
 if not exists(select 1 from pg_proc p join pg_roles o on p.proowner=o.oid where p.oid='public.r5_wallet_session_state(uuid,uuid,text,timestamptz)'::regprocedure and p.prosecdef and o.rolname='r5_wallet_lifecycle_owner' and not(o.rolcanlogin or o.rolsuper or o.rolbypassrls) and p.proconfig @> array['search_path=""']) then raise exception 'C actual wallet state owner drift';end if;
 foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
  if has_function_privilege(r,'public.r5_wallet_session_state(uuid,uuid,text,timestamptz)','EXECUTE') is distinct from (r='service_role') then raise exception 'C actual wallet state ACL drift %',r;end if;
 end loop;
 if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid='public.r5_wallet_session_state(uuid,uuid,text,timestamptz)'::regprocedure and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or x.is_grantable)) then raise exception 'C actual wallet state grant drift';end if;
 if has_function_privilege('service_role','v4_channel_admin_private.r5_auth_session_live(uuid,uuid)','EXECUTE') or has_function_privilege('service_role','v4_channel_admin_private.r5_lock_session(uuid,uuid,text,timestamptz)','EXECUTE') then raise exception 'C private lock helper exposed';end if;
 if has_table_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,DELETE') or has_any_column_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'C identity table reopened';end if;
end $acl$;
commit;
