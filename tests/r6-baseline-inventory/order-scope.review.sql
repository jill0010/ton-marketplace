-- REVIEW ONLY: exact final installed-source fingerprints from ace010a CI.
-- No production migration; preserve historical tests before applying overlay.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
set local search_path=pg_catalog;
do $source$ declare f text; expected text;begin
 for f,expected in select * from (values
 ('public.v4_offchain_reserve(uuid,uuid,text,timestamptz,text,uuid,text,text,text,uuid)','a1745eaa49f70b67abba685f6aeb7e56'),
 ('public.v4_offchain_cancel_reservation(uuid,uuid,text,timestamptz,uuid)','6b6ed45c116d1c7382358243eb56ea80'),
 ('public.v4_offchain_bind_recipient(uuid,uuid,text,timestamptz,uuid)','a0223cdbdc2ba64a1efa2b3215b1e02b'),
 ('public.v4_offchain_request_delivery_cancel(uuid,uuid,text,timestamptz,uuid)','cfa45584d988286274c86d5d11c97988')
 ) s(f,h) loop
 if to_regprocedure(f) is null or md5(pg_get_functiondef(to_regprocedure(f))) is distinct from expected then raise exception 'R6 B installed source drift: %',f;end if;
 end loop;
end $source$;
-- Legacy reserve is read-only idempotent recovery of an existing matching
-- request, never a creator of a new unpaid/exclusive order. Edge remains off.
create or replace function public.v4_offchain_reserve(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text,p_revision uuid,p_price text,p_wallet text,p_recipient text,p_request uuid)
returns uuid language plpgsql volatile security invoker set search_path='' as $fn$
declare w text; existing public.v4_offchain_orders%rowtype;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 if p_recipient is null or p_recipient !~ '^[a-z0-9_]{1,32}$' or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' or p_request is null then raise exception 'Invalid reservation';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41963));
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
 if w is null or w is distinct from p_wallet then raise exception 'Verified wallet required';end if;
 select * into existing from public.v4_offchain_orders where buyer_telegram_id=p_id and request_id=p_request for update;
 if found then
  if existing.chat_id is distinct from p_chat or existing.buyer_wallet is distinct from w or existing.recipient_username is distinct from p_recipient or existing.price_nano::text is distinct from p_price then raise exception 'Request mismatch';end if;
  if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
  return existing.id;
 end if;
 raise exception 'OFFCHAIN_RESERVATIONS_DISABLED' using errcode='42501';
end $fn$;
create or replace function public.v4_offchain_cancel_reservation(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 perform 1 from public.v4_offchain_orders o where o.id=p_order and o.buyer_telegram_id=p_id and o.state='reserved' for update;
 if not found or not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 update public.v4_offchain_orders o set state=case when o.expires_at<=clock_timestamp() then 'expired' else 'cancelled' end,ended_at=clock_timestamp()
 where o.id=p_order and o.buyer_telegram_id=p_id and o.state='reserved' and not exists(select 1 from public.v4_offchain_delivery d where d.order_id=o.id);
 return found;
end $fn$;
create or replace function public.v4_offchain_bind_recipient(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare u text;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 select normalized_username into u from v4_channel_admin_private.r5_business_identity_username(p_actor,p_session,p_id,p_verified_at);
 if not found or u is null then return false;end if;
 perform 1 from public.v4_offchain_orders o where o.id=p_order and o.state='reserved' and o.recipient_username=u and o.seller_telegram_id<>p_id for update;
 if not found or not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 update public.v4_offchain_orders o set recipient_telegram_id=p_id
 where o.id=p_order and o.state='reserved' and o.expires_at>clock_timestamp()
 and o.recipient_username=u and o.seller_telegram_id<>p_id
 and (o.recipient_telegram_id is null or o.recipient_telegram_id=p_id)
 and not exists(select 1 from public.v4_offchain_delivery d where d.order_id=o.id);
 return found;
end $fn$;
create or replace function public.v4_offchain_request_delivery_cancel(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare d public.v4_offchain_delivery%rowtype; n integer;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41964));
 -- Match timeout/agreements parent-before-delivery row lock ordering.
 perform 1 from public.v4_offchain_orders o where o.id=p_order and o.buyer_telegram_id=p_id for update;
 if not found then return false;end if;
 select x.* into d from public.v4_offchain_delivery x join public.v4_offchain_orders o on o.id=x.order_id where x.order_id=p_order and o.buyer_telegram_id=p_id and x.chat_id=o.chat_id for update of x;
 if not found or not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 if d.recipient_seen_at is not null then return false;end if;
 if d.state='cancel_review' then return true;end if;
 if d.state<>'awaiting_delivery' or d.funded_at>clock_timestamp()-interval '24 hours' then return false;end if;
 select count(*) into n from public.v4_offchain_delivery x join public.v4_offchain_orders o on o.id=x.order_id
 where o.buyer_telegram_id=p_id and x.cancellation_source is distinct from 'timeout' and (x.cancellation_requested_at at time zone 'Asia/Shanghai')::date=(clock_timestamp() at time zone 'Asia/Shanghai')::date;
 if n>=10 or not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 update public.v4_offchain_delivery set state='cancel_review',cancellation_source='buyer',cancellation_requested_at=clock_timestamp(),revision=gen_random_uuid(),observed_at=null where order_id=p_order;
 insert into public.v4_offchain_delivery_notices(order_id,kind) values(p_order,'cancel') on conflict do nothing;
 return true;
end $fn$;
-- No change in grants or ownership; check existing exact ACLs instead.
do $acl$ declare f text;r text;begin
 foreach f in array array['public.v4_offchain_reserve(uuid,uuid,text,timestamptz,text,uuid,text,text,text,uuid)','public.v4_offchain_cancel_reservation(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_bind_recipient(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_request_delivery_cancel(uuid,uuid,text,timestamptz,uuid)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'R6 B ACL mismatch % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p where p.oid=to_regprocedure(f) and not p.prosecdef and p.proconfig @> array['search_path=""'] and p.proowner=(select oid from pg_roles where rolname='r5_lab')) then raise exception 'R6 B security mode drift %',f;end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or x.is_grantable)) then raise exception 'R6 B unsafe grant %',f;end if;
 end loop;
end $acl$;
commit;
