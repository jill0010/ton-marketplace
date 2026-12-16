-- P2.2 candidate only: no payment payload, authorization, sale or business lock.
-- Install in disposable CI DB first; not a production migration authorization.
begin;
alter table public.v4_offchain_channels add column purchase_epoch uuid not null default gen_random_uuid();
create function public.v4_offchain_purchase_epoch()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 if row(new.chat_id,new.chat_type,new.state,new.username,new.seller_telegram_id,new.price_nano,new.payout_wallet)
 is distinct from row(old.chat_id,old.chat_type,old.state,old.username,old.seller_telegram_id,old.price_nano,old.payout_wallet)
 then new.purchase_epoch:=gen_random_uuid();else new.purchase_epoch:=old.purchase_epoch;end if;
 return new;
end $fn$;
create trigger v4_offchain_purchase_epoch before update on public.v4_offchain_channels for each row execute function public.v4_offchain_purchase_epoch();

-- No unique constraint on chat_id or active buyer: a quote does not occupy a listing.
create table public.v4_offchain_purchase_intents(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null,
 buyer_actor uuid not null,
 buyer_telegram_id text not null check(buyer_telegram_id ~ '^[1-9][0-9]{0,19}$'),
 buyer_wallet text not null check(buyer_wallet ~ '^0:[0-9a-f]{64}$'),
 chat_id text not null references public.v4_offchain_channels(chat_id),
 purchase_epoch uuid not null,
 username text not null,
 seller_telegram_id text not null,
 seller_wallet text not null check(seller_wallet ~ '^0:[0-9a-f]{64}$'),
 recipient_username text not null check(recipient_username ~ '^[a-z0-9_]{1,32}$'),
 recipient_telegram_id text check(recipient_telegram_id ~ '^[1-9][0-9]{0,19}$'),
 recipient_confirmed_at timestamptz,
 recipient_code_digest text unique check(recipient_code_digest ~ '^[0-9a-f]{64}
 price_nano bigint not null check(price_nano between 1 and 999999999999999999),
 reserve_nano bigint not null default 200000000 check(reserve_nano=200000000),
 fee_bps integer not null check(fee_bps between 0 and 500),
 policy_revision uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 unique(buyer_telegram_id,request_id),
 check(buyer_telegram_id<>seller_telegram_id and buyer_wallet<>seller_wallet),
 check(recipient_telegram_id is null or recipient_telegram_id<>seller_telegram_id),
 check((recipient_telegram_id is null)=(recipient_confirmed_at is null)),
 check(recipient_telegram_id is null or recipient_code_digest is null),
 check(expires_at>created_at)
);
alter table public.v4_offchain_purchase_intents enable row level security;
revoke all on public.v4_offchain_purchase_intents from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_purchase_intents to service_role;
grant update(recipient_telegram_id,recipient_confirmed_at,recipient_code_digest) on public.v4_offchain_purchase_intents to service_role;
create index v4_offchain_intent_expiry on public.v4_offchain_purchase_intents(expires_at);
create index v4_offchain_intent_asset on public.v4_offchain_purchase_intents(chat_id,purchase_epoch);
-- Narrow internal read of existing commercial policy; no client-visible privilege.
create function v4_channel_admin_private.purchase_preview_policy()
returns table(fee_bps integer,revision uuid) language sql stable security definer set search_path='' as $fn$
 select p.fee_bps,p.revision from v4_channel_admin_private.trade_policy p where p.singleton
$fn$;
revoke all on function v4_channel_admin_private.purchase_preview_policy() from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.purchase_preview_policy() to service_role;

create function public.v4_offchain_intent_status(p_intent uuid)
returns text language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; c public.v4_offchain_channels%rowtype; pol uuid; j jsonb;
begin
 select * into i from public.v4_offchain_purchase_intents where id=p_intent;
 if not found then return 'unavailable';end if;
 if i.expires_at<=clock_timestamp() then return 'expired';end if;
 select * into c from public.v4_offchain_channels where chat_id=i.chat_id;
 select revision into pol from v4_channel_admin_private.purchase_preview_policy();
 if not found or pol is distinct from i.policy_revision or c.purchase_epoch is distinct from i.purchase_epoch or c.state is distinct from 'listed' then return 'invalidated';end if;
 j:=public.v4_offchain_catalog(i.chat_id,0);
 if jsonb_array_length(j)<>1 or (j->0->>'reserved')::boolean is distinct from false then return 'unavailable';end if;
 if i.recipient_telegram_id is null then return 'recipient_pending';end if;
 return 'prepared';
end $fn$;
-- Service-only projection. No payer address, recipient ID or seller identity returned.
create function public.v4_offchain_read_intent(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; w text; st text;
begin
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp();
 if not found then raise exception 'Telegram identity changed';end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id;
 if not found then return null;end if;
 select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
 if w is distinct from i.buyer_wallet then raise exception 'Verified wallet required';end if;
 st:=public.v4_offchain_intent_status(i.id);
 return jsonb_build_object('id',i.id,'chat_id',i.chat_id,'username',i.username,'recipient_username',i.recipient_username,'recipient_verified',i.recipient_telegram_id is not null,'price_nano',i.price_nano::text,'reserve_nano',i.reserve_nano::text,'fee_bps',i.fee_bps,'expires_at',i.expires_at,'status',st,'payment_enabled',false,'may_broadcast',false);
end $fn$;

create function public.v4_offchain_prepare_intent(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text,p_price text,p_wallet text,p_recipient text,p_request uuid)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare c public.v4_offchain_channels%rowtype; i public.v4_offchain_purchase_intents%rowtype; w text; u text; fee integer; pol uuid; j jsonb; ts timestamptz;
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,19}$' or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' or p_recipient is null or p_recipient !~ '^[a-z0-9_]{1,32}$' or p_request is null or p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' then raise exception 'Invalid intent';end if;
 -- Short DB transaction serialization by buyer for idempotency, not a commercial lock.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41983));
 select lower(username) into u from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for share;
 if not found then raise exception 'Telegram identity changed';end if;
 select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
 if w is null or w is distinct from p_wallet then raise exception 'Verified wallet required';end if;
 select * into i from public.v4_offchain_purchase_intents where buyer_telegram_id=p_id and request_id=p_request;
 if found then
  if i.buyer_actor is distinct from p_actor or i.chat_id is distinct from p_chat or i.price_nano::text is distinct from p_price or i.buyer_wallet is distinct from w or i.recipient_username is distinct from p_recipient then raise exception 'Request mismatch';end if;
  return public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,i.id);
 end if;
 -- Rate limit creation, not number of active intentions. Retried UUIDs bypass this check.
 if (select count(*) from public.v4_offchain_purchase_intents where buyer_telegram_id=p_id and created_at>clock_timestamp()-interval '1 minute')>=12 then raise exception 'Intent rate limited';end if;
 select * into c from public.v4_offchain_channels where chat_id=p_chat for share;
 if not found or c.state<>'listed' or c.price_nano::text is distinct from p_price or c.checked_at<=clock_timestamp()-interval '3 minutes' then raise exception 'Listing changed';end if;
 if c.seller_telegram_id=p_id or c.payout_wallet=w then raise exception 'Self purchase';end if;
 j:=public.v4_offchain_catalog(p_chat,0);
 if jsonb_array_length(j)<>1 or (j->0->>'reserved')::boolean is distinct from false then raise exception 'Listing unavailable';end if;
 select fee_bps,revision into strict fee,pol from v4_channel_admin_private.purchase_preview_policy();
 ts:=clock_timestamp();
 insert into public.v4_offchain_purchase_intents(request_id,buyer_actor,buyer_telegram_id,buyer_wallet,chat_id,purchase_epoch,username,seller_telegram_id,seller_wallet,recipient_username,recipient_telegram_id,recipient_confirmed_at,price_nano,fee_bps,policy_revision,created_at,expires_at)
 values(p_request,p_actor,p_id,w,c.chat_id,c.purchase_epoch,c.username,c.seller_telegram_id,c.payout_wallet,p_recipient,case when u=p_recipient then p_id end,case when u=p_recipient then ts end,c.price_nano,fee,pol,ts,ts+interval '10 minutes') returning * into i;
 return public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,i.id);
end $fn$;
-- Separate one-time 256-bit bearer code, only its SHA-256 digest stored.
-- The buyer can rotate it before confirmation; the old code immediately ceases to work.
create function public.v4_offchain_issue_intent_code(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_digest text)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; j jsonb;
begin
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return false;end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id for update;
 if not found then return false;end if;
 j:=public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,p_intent);
 if j is null or j->>'status' is distinct from 'recipient_pending' then return false;end if;
 update public.v4_offchain_purchase_intents set recipient_code_digest=p_digest where id=i.id;
 return found;
end $fn$;

-- Recipient sees only a minimal preview, and only after matching the requested username.
-- No wallet, private buyer ID, intent UUID or code digest is returned.
create function public.v4_offchain_preview_intent_recipient(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_digest text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; u text;
begin
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return null;end if;
 select lower(username) into u from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp();
 if not found then raise exception 'Telegram identity changed';end if;
 select * into i from public.v4_offchain_purchase_intents where recipient_code_digest=p_digest;
 if not found or p_id=i.seller_telegram_id or u is distinct from i.recipient_username or public.v4_offchain_intent_status(i.id) is distinct from 'recipient_pending' then return null;end if;
 return jsonb_build_object('chat_id',i.chat_id,'username',i.username,'recipient_username',i.recipient_username,'expires_at',i.expires_at,'payment_enabled',false,'may_broadcast',false);
end $fn$;

-- Only explicit confirmation consumes the code and binds the immutable recipient ID.
create function public.v4_offchain_confirm_intent_recipient(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_digest text)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; u text;
begin
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return false;end if;
 select lower(username) into u from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for share;
 if not found then raise exception 'Telegram identity changed';end if;
 select * into i from public.v4_offchain_purchase_intents where recipient_code_digest=p_digest for update;
 if not found or p_id=i.seller_telegram_id or u is distinct from i.recipient_username then return false;end if;
 if public.v4_offchain_intent_status(i.id) is distinct from 'recipient_pending' then return false;end if;
 update public.v4_offchain_purchase_intents set recipient_telegram_id=p_id,recipient_confirmed_at=clock_timestamp(),recipient_code_digest=null where id=i.id and recipient_telegram_id is null and recipient_code_digest=p_digest;
 return found;
end $fn$;
revoke all on function public.v4_offchain_purchase_epoch(),public.v4_offchain_intent_status(uuid),public.v4_offchain_read_intent(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_prepare_intent(uuid,uuid,text,timestamptz,text,text,text,text,uuid),public.v4_offchain_issue_intent_code(uuid,uuid,text,timestamptz,uuid,text),public.v4_offchain_preview_intent_recipient(uuid,uuid,text,timestamptz,text),public.v4_offchain_confirm_intent_recipient(uuid,uuid,text,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_purchase_epoch(),public.v4_offchain_intent_status(uuid),public.v4_offchain_read_intent(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_prepare_intent(uuid,uuid,text,timestamptz,text,text,text,text,uuid),public.v4_offchain_issue_intent_code(uuid,uuid,text,timestamptz,uuid,text),public.v4_offchain_preview_intent_recipient(uuid,uuid,text,timestamptz,text),public.v4_offchain_confirm_intent_recipient(uuid,uuid,text,timestamptz,text) to service_role;
commit;
),
 price_nano bigint not null check(price_nano between 1 and 999999999999999999),
 reserve_nano bigint not null default 200000000 check(reserve_nano=200000000),
 fee_bps integer not null check(fee_bps between 0 and 500),
 policy_revision uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 unique(buyer_telegram_id,request_id),
 check(buyer_telegram_id<>seller_telegram_id and buyer_wallet<>seller_wallet),
 check(recipient_telegram_id is null or recipient_telegram_id<>seller_telegram_id),
 check((recipient_telegram_id is null)=(recipient_confirmed_at is null)),
 check(expires_at>created_at)
);
alter table public.v4_offchain_purchase_intents enable row level security;
revoke all on public.v4_offchain_purchase_intents from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_purchase_intents to service_role;
grant update(recipient_telegram_id,recipient_confirmed_at) on public.v4_offchain_purchase_intents to service_role;
create index v4_offchain_intent_expiry on public.v4_offchain_purchase_intents(expires_at);
create index v4_offchain_intent_asset on public.v4_offchain_purchase_intents(chat_id,purchase_epoch);
-- Narrow internal read of existing commercial policy; no client-visible privilege.
create function v4_channel_admin_private.purchase_preview_policy()
returns table(fee_bps integer,revision uuid) language sql stable security definer set search_path='' as $fn$
 select p.fee_bps,p.revision from v4_channel_admin_private.trade_policy p where p.singleton
$fn$;
revoke all on function v4_channel_admin_private.purchase_preview_policy() from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.purchase_preview_policy() to service_role;

create function public.v4_offchain_intent_status(p_intent uuid)
returns text language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; c public.v4_offchain_channels%rowtype; pol uuid; j jsonb;
begin
 select * into i from public.v4_offchain_purchase_intents where id=p_intent;
 if not found then return 'unavailable';end if;
 if i.expires_at<=clock_timestamp() then return 'expired';end if;
 select * into c from public.v4_offchain_channels where chat_id=i.chat_id;
 select revision into pol from v4_channel_admin_private.purchase_preview_policy();
 if not found or pol is distinct from i.policy_revision or c.purchase_epoch is distinct from i.purchase_epoch or c.state is distinct from 'listed' then return 'invalidated';end if;
 j:=public.v4_offchain_catalog(i.chat_id,0);
 if jsonb_array_length(j)<>1 or (j->0->>'reserved')::boolean is distinct from false then return 'unavailable';end if;
 if i.recipient_telegram_id is null then return 'recipient_pending';end if;
 return 'prepared';
end $fn$;
-- Service-only projection. No payer address, recipient ID or seller identity returned.
create function public.v4_offchain_read_intent(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; w text; st text;
begin
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp();
 if not found then raise exception 'Telegram identity changed';end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id;
 if not found then return null;end if;
 select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
 if w is distinct from i.buyer_wallet then raise exception 'Verified wallet required';end if;
 st:=public.v4_offchain_intent_status(i.id);
 return jsonb_build_object('id',i.id,'chat_id',i.chat_id,'username',i.username,'recipient_username',i.recipient_username,'recipient_verified',i.recipient_telegram_id is not null,'price_nano',i.price_nano::text,'reserve_nano',i.reserve_nano::text,'fee_bps',i.fee_bps,'expires_at',i.expires_at,'status',st,'payment_enabled',false,'may_broadcast',false);
end $fn$;

create function public.v4_offchain_prepare_intent(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text,p_price text,p_wallet text,p_recipient text,p_request uuid)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare c public.v4_offchain_channels%rowtype; i public.v4_offchain_purchase_intents%rowtype; w text; u text; fee integer; pol uuid; j jsonb; ts timestamptz;
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,19}$' or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' or p_recipient is null or p_recipient !~ '^[a-z0-9_]{1,32}$' or p_request is null or p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' then raise exception 'Invalid intent';end if;
 -- Short DB transaction serialization by buyer for idempotency, not a commercial lock.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41983));
 select lower(username) into u from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for share;
 if not found then raise exception 'Telegram identity changed';end if;
 select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
 if w is null or w is distinct from p_wallet then raise exception 'Verified wallet required';end if;
 select * into i from public.v4_offchain_purchase_intents where buyer_telegram_id=p_id and request_id=p_request;
 if found then
  if i.buyer_actor is distinct from p_actor or i.chat_id is distinct from p_chat or i.price_nano::text is distinct from p_price or i.buyer_wallet is distinct from w or i.recipient_username is distinct from p_recipient then raise exception 'Request mismatch';end if;
  return public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,i.id);
 end if;
 -- Rate limit creation, not number of active intentions. Retried UUIDs bypass this check.
 if (select count(*) from public.v4_offchain_purchase_intents where buyer_telegram_id=p_id and created_at>clock_timestamp()-interval '1 minute')>=12 then raise exception 'Intent rate limited';end if;
 select * into c from public.v4_offchain_channels where chat_id=p_chat for share;
 if not found or c.state<>'listed' or c.price_nano::text is distinct from p_price or c.checked_at<=clock_timestamp()-interval '3 minutes' then raise exception 'Listing changed';end if;
 if c.seller_telegram_id=p_id or c.payout_wallet=w then raise exception 'Self purchase';end if;
 j:=public.v4_offchain_catalog(p_chat,0);
 if jsonb_array_length(j)<>1 or (j->0->>'reserved')::boolean is distinct from false then raise exception 'Listing unavailable';end if;
 select fee_bps,revision into strict fee,pol from v4_channel_admin_private.purchase_preview_policy();
 ts:=clock_timestamp();
 insert into public.v4_offchain_purchase_intents(request_id,buyer_actor,buyer_telegram_id,buyer_wallet,chat_id,purchase_epoch,username,seller_telegram_id,seller_wallet,recipient_username,recipient_telegram_id,recipient_confirmed_at,price_nano,fee_bps,policy_revision,created_at,expires_at)
 values(p_request,p_actor,p_id,w,c.chat_id,c.purchase_epoch,c.username,c.seller_telegram_id,c.payout_wallet,p_recipient,case when u=p_recipient then p_id end,case when u=p_recipient then ts end,c.price_nano,fee,pol,ts,ts+interval '10 minutes') returning * into i;
 return public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,i.id);
end $fn$;
-- UUID is a private confirmation challenge, delivered in a future explicit recipient link.
-- Recipient must authenticate and match the requested username at confirmation.
-- Never overwrite the bound immutable Telegram ID or accept a seller as recipient.
create function public.v4_offchain_confirm_intent_recipient(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; u text;
begin
 select lower(username) into u from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for share;
 if not found then raise exception 'Telegram identity changed';end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent for update;
 if not found or p_id=i.seller_telegram_id or u is distinct from i.recipient_username then return false;end if;
 if public.v4_offchain_intent_status(i.id) not in ('recipient_pending','prepared') then return false;end if;
 if i.recipient_telegram_id is not null then return i.recipient_telegram_id=p_id;end if;
 update public.v4_offchain_purchase_intents set recipient_telegram_id=p_id,recipient_confirmed_at=clock_timestamp() where id=i.id and recipient_telegram_id is null;
 return found;
end $fn$;
revoke all on function public.v4_offchain_purchase_epoch(),public.v4_offchain_intent_status(uuid),public.v4_offchain_read_intent(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_prepare_intent(uuid,uuid,text,timestamptz,text,text,text,text,uuid),public.v4_offchain_issue_intent_code(uuid,uuid,text,timestamptz,uuid,text),public.v4_offchain_preview_intent_recipient(uuid,uuid,text,timestamptz,text),public.v4_offchain_confirm_intent_recipient(uuid,uuid,text,timestamptz,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_purchase_epoch(),public.v4_offchain_intent_status(uuid),public.v4_offchain_read_intent(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_prepare_intent(uuid,uuid,text,timestamptz,text,text,text,text,uuid),public.v4_offchain_issue_intent_code(uuid,uuid,text,timestamptz,uuid,text),public.v4_offchain_preview_intent_recipient(uuid,uuid,text,timestamptz,text),public.v4_offchain_confirm_intent_recipient(uuid,uuid,text,timestamptz,text) to service_role;
commit;
