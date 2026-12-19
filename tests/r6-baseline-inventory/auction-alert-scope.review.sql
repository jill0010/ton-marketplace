-- REVIEW ONLY. Install in the disposable assembled lab after historical regressions.
-- No runtime worker, external send, production migration or actual auction operation.
begin;
set local search_path=pg_catalog;
do $guard$ declare f text;h text;begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 for f,h in select * from (values
 ('public.v4_auction_alert_preference(text,uuid,uuid,boolean)','6fc37b03fa7d53f3bd342d4c05c24754'),
 ('public.v4_auction_queue_customer_alerts()','68717785571e1ff172763db90d9c0543'),
 ('public.v4_auction_claim_customer_alert()','731cc9500e92f9b23d0d21b3ac6a7e29'),
 ('public.v4_auction_finish_customer_alert(text,uuid,text,text,integer)','7604b919f1d9ab2fc95c3af64a1f6ede')
 ) v(f,h) loop
 if to_regprocedure(f) is null or md5(pg_get_functiondef(to_regprocedure(f))) is distinct from h then raise exception 'D alert installed source drift %',f;end if;
 end loop;
 if exists(select 1 from pg_roles where rolname='r6_alert_owner') then raise exception 'unexpected preexisting alert owner';end if;
end $guard$;
create role r6_alert_owner nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema public,private,v4_channel_admin_private to r6_alert_owner;
grant execute on function v4_channel_admin_private.r5_business_identity_live(uuid,uuid,text,timestamptz) to r6_alert_owner;
alter table public.v4_auction_alert_preferences add column identity_revision timestamptz;
-- now() is a transaction timestamp, not a subscription incarnation.
-- Keep it for chronology, but bind every new subscription to a distinct UUID.
alter table public.v4_auction_subscriptions add column subscription_generation uuid not null default gen_random_uuid();
alter table public.v4_auction_alert_outbox add column identity_revision timestamptz,add column subscription_created_at timestamptz,add column subscription_generation uuid,add column dispatch_authorized_at timestamptz;
-- Old rows have no exact revision; do not synthesize consent or revive them.
revoke insert,update,delete,truncate,references,trigger on public.v4_auction_alert_preferences,public.v4_auction_alert_outbox from service_role;
grant select,insert,update,delete on public.v4_auction_alert_preferences to r6_alert_owner;
grant select,insert,update on public.v4_auction_alert_outbox to r6_alert_owner;
create policy r6_alert_preference_owner on public.v4_auction_alert_preferences for all to r6_alert_owner using(true) with check(true);
create policy r6_alert_outbox_read on public.v4_auction_alert_outbox for select to r6_alert_owner using(true);
create policy r6_alert_outbox_insert on public.v4_auction_alert_outbox for insert to r6_alert_owner with check(status='pending' and identity_revision is not null and subscription_created_at is not null and subscription_generation is not null);
create policy r6_alert_outbox_update on public.v4_auction_alert_outbox for update to r6_alert_owner using(true) with check(true);
-- Row-locking SELECT requires UPDATE on at least one column. Lock-only
-- RLS policies deny actual writes to the wallet and projection/subscription tables.
alter table private.wallet_identity_sessions enable row level security;
grant select(auth_user_id,wallet_identity_id,proof_expires_at),update(proof_expires_at) on private.wallet_identity_sessions to r6_alert_owner;
grant select(id,network,raw_address) on private.wallet_identities to r6_alert_owner;
create policy r6_alert_wallet_read on private.wallet_identity_sessions for select to r6_alert_owner using(true);
create policy r6_alert_wallet_lock_only on private.wallet_identity_sessions for update to r6_alert_owner using(true) with check(false);
grant select,update(created_at) on public.v4_auction_subscriptions to r6_alert_owner;
create policy r6_alert_subscription_read on public.v4_auction_subscriptions for select to r6_alert_owner using(true);
create policy r6_alert_subscription_lock_only on public.v4_auction_subscriptions for update to r6_alert_owner using(true) with check(false);
grant select,update(observed_at) on public.v4_nft_auctions to r6_alert_owner;
create policy r6_alert_auction_read on public.v4_nft_auctions for select to r6_alert_owner using(true);
create policy r6_alert_auction_lock_only on public.v4_nft_auctions for update to r6_alert_owner using(true) with check(false);
grant select on public.v4_nft_auction_bids to r6_alert_owner;
create policy r6_alert_bid_read on public.v4_nft_auction_bids for select to r6_alert_owner using(true);

-- NULL = contention, FALSE = invalid authority. The worker never waits
-- for a native/wallet advisory key while holding the shared worker lock.
create function v4_channel_admin_private.r6_alert_scope(w text,a uuid,s uuid,i text,r timestamptz)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
begin
 if w is null or w !~ '^0:[a-f0-9]{64}$' or a is null or s is null or i is null or r is null then return false;end if;
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(a::text||':'||s::text,0)) then return null;end if;
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(w,0)) then return null;end if;
 if not v4_channel_admin_private.r5_business_identity_live(a,s,i,r) then return false;end if;
 perform 1 from private.wallet_identity_sessions x join private.wallet_identities y on y.id=x.wallet_identity_id
 where x.auth_user_id=a and x.proof_expires_at>clock_timestamp() and y.network='-239' and y.raw_address=w for share of x;
 if not found then return false;end if;
 return v4_channel_admin_private.r5_business_identity_live(a,s,i,r);
end $fn$;
alter function v4_channel_admin_private.r6_alert_scope(text,uuid,uuid,text,timestamptz) owner to r6_alert_owner;
revoke all on function v4_channel_admin_private.r6_alert_scope(text,uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;

-- Old client request has no observed revision; fail closed, including opt-out.
-- The new overload needs explicit actor/session/id/revision and exact wallet.
create or replace function public.v4_auction_alert_preference(p_wallet text,p_actor uuid,p_session uuid,p_enabled boolean)
returns boolean language plpgsql security invoker set search_path='' as $fn$
begin
 raise exception 'Exact observed Telegram revision required' using errcode='42501';
end $fn$;
create function public.v4_auction_alert_preference(p_wallet text,p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $fn$
begin
 if p_enabled is null then raise exception 'invalid preference';end if;
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 if v4_channel_admin_private.r6_alert_scope(p_wallet,p_actor,p_session,p_id,p_verified_at) is distinct from true then raise exception 'Alert authority changed or busy' using errcode='42501';end if;
 if not p_enabled then
  delete from public.v4_auction_alert_preferences where wallet=p_wallet;
  update public.v4_auction_alert_outbox set status='suppressed' where wallet=p_wallet and status='pending';
  return false;
 end if;
 insert into public.v4_auction_alert_preferences(wallet,actor,session_id,telegram_id,identity_revision)
 values(p_wallet,p_actor,p_session,p_id,p_verified_at)
 on conflict(wallet) do update set actor=excluded.actor,session_id=excluded.session_id,telegram_id=excluded.telegram_id,identity_revision=excluded.identity_revision,consent_at=clock_timestamp()
 where (v4_auction_alert_preferences.actor,v4_auction_alert_preferences.session_id,v4_auction_alert_preferences.telegram_id,v4_auction_alert_preferences.identity_revision) is distinct from (excluded.actor,excluded.session_id,excluded.telegram_id,excluded.identity_revision);
 return true;
end $fn$;

-- Revalidate exact consent and subscription generation, native identity and
-- current auction before claim or retry. Row locks coordinate even a
-- subscription deletion or projection change that does not use advisory keys.
create function v4_channel_admin_private.r6_alert_event_live(o public.v4_auction_alert_outbox)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare ok boolean;
begin
 if o.identity_revision is null or o.subscription_created_at is null or o.subscription_generation is null then return false;end if;
 ok:=v4_channel_admin_private.r6_alert_scope(o.wallet,o.actor,o.session_id,o.telegram_id,o.identity_revision);
 if ok is distinct from true then return ok;end if;
 if not exists(select 1 from public.v4_auction_alert_preferences p where p.wallet=o.wallet and p.actor=o.actor and p.session_id=o.session_id and p.telegram_id=o.telegram_id and p.identity_revision=o.identity_revision and p.consent_at=o.consent_at) then return false;end if;
 perform 1 from public.v4_auction_subscriptions w where w.wallet=o.wallet and w.auction_ref=o.auction_ref and w.created_at=o.subscription_created_at and w.subscription_generation=o.subscription_generation for share;
 if not found then return false;end if;
 perform 1 from public.v4_nft_auctions a where a.id=o.auction_ref and a.network_global_id=-239 and a.public_visible and not a.operations_hold and (
 (o.kind='highest_bid' and a.state='active' and a.highest_nano=o.amount_nano) or
 (o.kind='ending_soon' and a.state='active' and a.ends_at=o.deadline and a.ends_at>extract(epoch from clock_timestamp())) or
 (o.kind='sold' and a.state='settled' and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='settled' and b.receipt_hash is not null and b.principal_nano=a.highest_nano))) for share;
 return found;
end $fn$;
alter function v4_channel_admin_private.r6_alert_event_live(public.v4_auction_alert_outbox) owner to r6_alert_owner;
revoke all on function v4_channel_admin_private.r6_alert_event_live(public.v4_auction_alert_outbox) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;

create or replace function public.v4_auction_queue_customer_alerts()
returns integer language plpgsql security definer set search_path='' as $fn$
declare n integer:=0; x record; o public.v4_auction_alert_outbox%rowtype;
begin
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 for x in
 select distinct on (p.telegram_id,a.id,e.kind,e.suffix)
 p.telegram_id||':'||a.id::text||':'||e.kind||':'||e.suffix as event_key,a.id as auction_ref,p.wallet,p.actor,p.session_id,p.telegram_id,p.identity_revision,p.consent_at,w.created_at as subscription_created_at,w.subscription_generation,e.kind,a.title,a.highest_nano as amount_nano,a.ends_at as deadline
 from public.v4_auction_alert_preferences p
 join public.v4_auction_subscriptions w on w.wallet=p.wallet
 join public.v4_nft_auctions a on a.id=w.auction_ref
 cross join lateral (values
 ('highest_bid',coalesce(a.highest_nano,'0'),a.state='active' and a.highest_nano is not null and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='leading' and b.principal_nano=a.highest_nano and to_timestamp(b.accepted_at)>=greatest(w.created_at,p.consent_at))),
 ('ending_soon',coalesce(a.ends_at::text,'0'),a.state='active' and a.ends_at>extract(epoch from clock_timestamp()) and a.ends_at<=extract(epoch from clock_timestamp())+3600),
 ('sold','1',a.state='settled' and exists(select 1 from public.v4_nft_auction_bids b where b.auction_ref=a.id and b.state='settled' and b.receipt_hash is not null and b.principal_nano=a.highest_nano))
 ) e(kind,suffix,eligible)
 where p.identity_revision is not null and a.network_global_id=-239 and a.public_visible and not a.operations_hold and a.highest_nano is not null and e.eligible
 and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())
 and to_timestamp(a.observed_at)>=greatest(w.created_at,p.consent_at)
 and not exists(select 1 from public.v4_auction_alert_outbox z where z.event_key=p.telegram_id||':'||a.id::text||':'||e.kind||':'||e.suffix)
 order by p.telegram_id,a.id,e.kind,e.suffix,p.wallet limit 500
 loop
  o.event_key:=x.event_key;o.auction_ref:=x.auction_ref;o.wallet:=x.wallet;o.actor:=x.actor;o.session_id:=x.session_id;o.telegram_id:=x.telegram_id;o.identity_revision:=x.identity_revision;o.consent_at:=x.consent_at;o.subscription_created_at:=x.subscription_created_at;o.subscription_generation:=x.subscription_generation;o.kind:=x.kind;o.title:=x.title;o.amount_nano:=x.amount_nano;o.deadline:=x.deadline;
  if v4_channel_admin_private.r6_alert_event_live(o) is distinct from true then continue;end if;
  insert into public.v4_auction_alert_outbox(event_key,auction_ref,wallet,actor,session_id,telegram_id,identity_revision,consent_at,subscription_created_at,subscription_generation,kind,title,amount_nano,deadline)
  values(o.event_key,o.auction_ref,o.wallet,o.actor,o.session_id,o.telegram_id,o.identity_revision,o.consent_at,o.subscription_created_at,o.subscription_generation,o.kind,o.title,o.amount_nano,o.deadline) on conflict(event_key) do nothing;
  if found then n:=n+1;end if;
 end loop;
 return n;
end $fn$;
create or replace function public.v4_auction_claim_customer_alert()
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare o public.v4_auction_alert_outbox%rowtype; ok boolean;
begin
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 for o in select * from public.v4_auction_alert_outbox where status='pending' order by created_at,event_key limit 500 loop
  ok:=v4_channel_admin_private.r6_alert_event_live(o);
  if ok is false then update public.v4_auction_alert_outbox set status='suppressed' where event_key=o.event_key and status='pending';continue;end if;
  if ok is null then continue;end if;
  if o.available_at>clock_timestamp() or o.attempts>=5 or exists(select 1 from public.v4_auction_alert_outbox where attempted_at>clock_timestamp()-interval '2 seconds')
   or exists(select 1 from public.v4_auction_alert_outbox z where z.telegram_id=o.telegram_id and z.attempted_at>clock_timestamp()-interval '60 seconds')
   or not exists(select 1 from public.v4_nft_auctions a where a.id=o.auction_ref and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())) then continue;end if;
  update public.v4_auction_alert_outbox set status='uncertain',attempted_at=clock_timestamp(),attempts=attempts+1,lease=gen_random_uuid(),dispatch_authorized_at=null where event_key=o.event_key and status='pending' returning * into o;
  if found then return to_jsonb(o);end if;
 end loop;
 return null;
end $fn$;
create or replace function public.v4_auction_finish_customer_alert(p_key text,p_lease uuid,p_result text,p_message text,p_delay integer)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare o public.v4_auction_alert_outbox%rowtype;ok boolean;next_state text;
begin
 if p_result is null or p_result not in ('sent','retry','failed','uncertain') or (p_result='sent' and coalesce(p_message,'') !~ '^[1-9][0-9]{0,19}$') then raise exception 'invalid result';end if;
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 select * into o from public.v4_auction_alert_outbox where event_key=p_key and lease=p_lease and status='uncertain';
 if not found or (p_result='sent' and o.dispatch_authorized_at is null) then return false;end if;
 -- A recorded transport result is historical evidence, not new authority.
 -- Only a new retry requires live exact consent and subscription.
 next_state:=p_result;
 if p_result='retry' then
  ok:=v4_channel_admin_private.r6_alert_event_live(o);
  if ok is null then return false;end if;
  next_state:=case when not ok then 'suppressed' when o.attempts>=5 then 'failed' else 'pending' end;
 end if;
 update public.v4_auction_alert_outbox set status=next_state,available_at=clock_timestamp()+make_interval(secs=>greatest(60,least(coalesce(p_delay,60),3600))),message_id=case when p_result='sent' then p_message else null end,lease=null
 where event_key=p_key and lease=p_lease and status='uncertain';
 return found;
end $fn$;
alter function public.v4_auction_alert_preference(text,uuid,uuid,text,timestamptz,boolean) owner to r6_alert_owner;
alter function public.v4_auction_queue_customer_alerts() owner to r6_alert_owner;
alter function public.v4_auction_claim_customer_alert() owner to r6_alert_owner;
alter function public.v4_auction_finish_customer_alert(text,uuid,text,text,integer) owner to r6_alert_owner;
revoke all on function public.v4_auction_alert_preference(text,uuid,uuid,text,timestamptz,boolean),public.v4_auction_queue_customer_alerts(),public.v4_auction_claim_customer_alert(),public.v4_auction_finish_customer_alert(text,uuid,text,text,integer) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function public.v4_auction_alert_preference(text,uuid,uuid,text,timestamptz,boolean),public.v4_auction_queue_customer_alerts(),public.v4_auction_claim_customer_alert(),public.v4_auction_finish_customer_alert(text,uuid,text,text,integer) to service_role;
-- Exact status projection, no direct identity-table lookup or identity details.
create function public.v4_auction_alert_status(p_wallet text,p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare enabled boolean;can_disable boolean;
begin
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 if v4_channel_admin_private.r6_alert_scope(p_wallet,p_actor,p_session,p_id,p_verified_at) is distinct from true then return null;end if;
 select exists(select 1 from public.v4_auction_alert_preferences p where p.wallet=p_wallet and p.actor=p_actor and p.session_id=p_session and p.telegram_id=p_id and p.identity_revision=p_verified_at) into enabled;
 -- A current verified wallet/session may opt out even an older consent for that wallet.
 select exists(select 1 from public.v4_auction_alert_preferences p where p.wallet=p_wallet) into can_disable;
 return jsonb_build_object('telegram_verified',true,'enabled',enabled,'can_disable',can_disable,'delivery_enabled',false);
end $fn$;
-- A claimed lease is not send authority. Recheck immediately before dispatch.
-- Never authorize the same lease twice. Unknown/busy state is not retry permission.
create function public.v4_auction_authorize_customer_alert(p_key text,p_lease uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare o public.v4_auction_alert_outbox%rowtype;ok boolean;
begin
 perform pg_catalog.pg_advisory_xact_lock(74210922);
 select * into o from public.v4_auction_alert_outbox where event_key=p_key and lease=p_lease and status='uncertain' and dispatch_authorized_at is null;
 if not found then return null;end if;
 ok:=v4_channel_admin_private.r6_alert_event_live(o);
 if ok is null then return null;end if;
 if not ok or not exists(select 1 from public.v4_nft_auctions a where a.id=o.auction_ref and a.observed_at between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp())) then
  update public.v4_auction_alert_outbox set status='suppressed',lease=null where event_key=p_key and lease=p_lease and status='uncertain' and dispatch_authorized_at is null;
  return null;
 end if;
 update public.v4_auction_alert_outbox set dispatch_authorized_at=clock_timestamp() where event_key=p_key and lease=p_lease and status='uncertain' and dispatch_authorized_at is null returning * into o;
 if not found then return null;end if;
 return to_jsonb(o);
end $fn$;
alter function public.v4_auction_alert_status(text,uuid,uuid,text,timestamptz) owner to r6_alert_owner;
alter function public.v4_auction_authorize_customer_alert(text,uuid) owner to r6_alert_owner;
revoke all on function public.v4_auction_alert_status(text,uuid,uuid,text,timestamptz),public.v4_auction_authorize_customer_alert(text,uuid) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function public.v4_auction_alert_status(text,uuid,uuid,text,timestamptz),public.v4_auction_authorize_customer_alert(text,uuid) to service_role;
do $acl$ declare f text;r text;t text;begin
 foreach f in array array['public.v4_auction_alert_preference(text,uuid,uuid,text,timestamptz,boolean)','public.v4_auction_queue_customer_alerts()','public.v4_auction_claim_customer_alert()','public.v4_auction_finish_customer_alert(text,uuid,text,text,integer)','public.v4_auction_alert_status(text,uuid,uuid,text,timestamptz)','public.v4_auction_authorize_customer_alert(text,uuid)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'D alert ACL drift % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure(f) and p.prosecdef and p.proconfig @> array['search_path=""'] and o.rolname='r6_alert_owner' and not(o.rolcanlogin or o.rolsuper or o.rolbypassrls)) then raise exception 'D alert owner drift %',f;end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or x.is_grantable)) then raise exception 'D alert unsafe ACL %',f;end if;
 end loop;
 foreach t in array array['public.v4_auction_alert_preferences','public.v4_auction_alert_outbox'] loop
  if has_table_privilege('service_role',t,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('service_role',t,'INSERT,UPDATE') then raise exception 'D alert direct write reopened %',t;end if;
 end loop;
 if has_function_privilege('service_role','v4_channel_admin_private.r6_alert_scope(text,uuid,uuid,text,timestamptz)','EXECUTE') or has_function_privilege('service_role','v4_channel_admin_private.r6_alert_event_live(public.v4_auction_alert_outbox)','EXECUTE') or has_any_column_privilege('r6_alert_owner','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('r6_alert_owner','public.v4_telegram_identities','SELECT,INSERT,UPDATE,DELETE') then raise exception 'D alert private authority leak';end if;
 if exists(select 1 from pg_auth_members m join pg_roles o on o.oid=m.member or o.oid=m.roleid where o.rolname='r6_alert_owner') then raise exception 'D alert role membership drift';end if;
end $acl$;
commit;
