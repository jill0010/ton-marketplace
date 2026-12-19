-- REVIEW ONLY. Disposable integrated CI, not an operational migration.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
-- The trusted business caller receives only the normalized username of the
-- exact live actor/session/identity revision. No service_role identity-table grant.
grant select(username) on public.v4_telegram_identities to r5_native_owner;
create function v4_channel_admin_private.r5_business_identity_username(a uuid,s uuid,i text,r timestamptz)
returns table(normalized_username text) language plpgsql volatile security definer set search_path='' as $fn$
begin
 if not v4_channel_admin_private.r5_business_identity_live(a,s,i,r) then return;end if;
 return query select lower(t.username) from public.v4_telegram_identities t
 where t.actor=a and t.session_id=s and t.telegram_id=i and t.verified_at=r and t.expires_at>clock_timestamp();
end $fn$;
alter function v4_channel_admin_private.r5_business_identity_username(uuid,uuid,text,timestamptz) owner to r5_native_owner;
revoke all on function v4_channel_admin_private.r5_business_identity_username(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.r5_business_identity_username(uuid,uuid,text,timestamptz) to service_role;

-- Original source supabase/operations/v4-offchain-purchase-intents.sql blob 2acd557626892f3ee36b40ce20403e1e2fb161f1.
-- Keep original RPC signatures, invoker privileges, business predicates and projections.
create or replace function public.v4_offchain_prepare_intent(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text,p_price text,p_wallet text,p_recipient text,p_request uuid)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare c public.v4_offchain_channels%rowtype; i public.v4_offchain_purchase_intents%rowtype; w text; u text; fee integer; pol uuid; j jsonb; ts timestamptz;
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,19}$' or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' or p_recipient is null or p_recipient !~ '^[a-z0-9_]{1,32}$' or p_request is null or p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' then raise exception 'Invalid intent';end if;
 -- Identity/native lock precedes buyer/object locks on every migrated path.
 select normalized_username into u from v4_channel_admin_private.r5_business_identity_username(p_actor,p_session,p_id,p_verified_at);
 if not found then raise exception 'Telegram identity changed' using errcode='42501';end if;
 -- Short DB transaction serialization by buyer for idempotency, not a commercial lock.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41983));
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
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 ts:=clock_timestamp();
 insert into public.v4_offchain_purchase_intents(request_id,buyer_actor,buyer_telegram_id,buyer_wallet,chat_id,purchase_epoch,username,seller_telegram_id,seller_wallet,recipient_username,recipient_telegram_id,recipient_confirmed_at,price_nano,fee_bps,policy_revision,created_at,expires_at)
 values(p_request,p_actor,p_id,w,c.chat_id,c.purchase_epoch,c.username,c.seller_telegram_id,c.payout_wallet,p_recipient,case when u=p_recipient then p_id end,case when u=p_recipient then ts end,c.price_nano,fee,pol,ts,ts+interval '10 minutes') returning * into i;
 return public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,i.id);
end $fn$;

create or replace function public.v4_offchain_issue_intent_code(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_digest text)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; j jsonb;
begin
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return false;end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id for update;
 if not found then return false;end if;
 j:=public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,p_intent);
 if j is null or j->>'status' is distinct from 'recipient_pending' then return false;end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 update public.v4_offchain_purchase_intents set recipient_code_digest=p_digest where id=i.id;
 return found;
end $fn$;

create or replace function public.v4_offchain_preview_intent_recipient(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_digest text)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; u text;
begin
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return null;end if;
 select normalized_username into u from v4_channel_admin_private.r5_business_identity_username(p_actor,p_session,p_id,p_verified_at);
 if not found then raise exception 'Telegram identity changed' using errcode='42501';end if;
 select * into i from public.v4_offchain_purchase_intents where recipient_code_digest=p_digest;
 if not found or p_id=i.seller_telegram_id or u is distinct from i.recipient_username or public.v4_offchain_intent_status(i.id) is distinct from 'recipient_pending' then return null;end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 return jsonb_build_object('chat_id',i.chat_id,'username',i.username,'recipient_username',i.recipient_username,'expires_at',i.expires_at,'payment_enabled',false,'may_broadcast',false);
end $fn$;

create or replace function public.v4_offchain_confirm_intent_recipient(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_digest text)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; u text;
begin
 if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return false;end if;
 select normalized_username into u from v4_channel_admin_private.r5_business_identity_username(p_actor,p_session,p_id,p_verified_at);
 if not found then raise exception 'Telegram identity changed' using errcode='42501';end if;
 select * into i from public.v4_offchain_purchase_intents where recipient_code_digest=p_digest for update;
 if not found or p_id=i.seller_telegram_id or u is distinct from i.recipient_username then return false;end if;
 if public.v4_offchain_intent_status(i.id) is distinct from 'recipient_pending' then return false;end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 update public.v4_offchain_purchase_intents set recipient_telegram_id=p_id,recipient_confirmed_at=clock_timestamp(),recipient_code_digest=null where id=i.id and recipient_telegram_id is null and recipient_code_digest=p_digest;
 return found;
end $fn$;

commit;
