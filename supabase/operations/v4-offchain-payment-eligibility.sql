begin;
-- P3.2 read-only review candidate. No signature, payable quote or reservation.
create function public.v4_offchain_eligibility_snapshot(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_epoch uuid,p_price text
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; c public.v4_offchain_channels%rowtype;
 r public.v4_offchain_admission_registry%rowtype; j jsonb; recipient_verified timestamptz;
begin
 if p_epoch is null or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' then return null;end if;
 j:=public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,p_intent);
 if j is null or j->>'status' is distinct from 'prepared' then return null;end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id;
 if not found or i.purchase_epoch is distinct from p_epoch or i.price_nano::text is distinct from p_price or i.recipient_telegram_id is null then return null;end if;
 select * into c from public.v4_offchain_channels where chat_id=i.chat_id;
 if not found or c.state is distinct from 'listed' or c.purchase_epoch is distinct from i.purchase_epoch or c.username is distinct from i.username
 or c.seller_telegram_id is distinct from i.seller_telegram_id or c.payout_wallet is distinct from i.seller_wallet or c.price_nano is distinct from i.price_nano
 or c.chat_type not in ('channel','supergroup') then return null;end if;
 select * into r from public.v4_offchain_admission_registry where chat_id=i.chat_id;
 if not found or r.network_global_id<>-3 then return null;end if;
 -- Require recent verified recipient login; not arbitrary Telegram username lookup.
 -- Conflicting recent names fail closed; old confirmations alone are insufficient.
 select max(t.verified_at) into recipient_verified from public.v4_telegram_identities t
 where t.telegram_id=i.recipient_telegram_id and t.expires_at>clock_timestamp() and t.verified_at>=clock_timestamp()-interval '5 minutes'
 and lower(t.username)=i.recipient_username;
 if recipient_verified is null or exists(select 1 from public.v4_telegram_identities t
 where t.telegram_id=i.recipient_telegram_id and t.expires_at>clock_timestamp()
 and t.verified_at>=clock_timestamp()-interval '5 minutes' and lower(t.username) is distinct from i.recipient_username) then return null;end if;
 if public.v4_offchain_intent_status(i.id) is distinct from 'prepared' then return null;end if;
 -- Private internal snapshot; never return this object to client.
 return jsonb_build_object('intent_id',i.id,'chat_id',i.chat_id,'chat_type',c.chat_type,'username',i.username,'seller_id',i.seller_telegram_id,
 'seller_wallet',i.seller_wallet,'buyer_id',i.buyer_telegram_id,'buyer_wallet',i.buyer_wallet,
 'recipient_id',i.recipient_telegram_id,'recipient_username',i.recipient_username,'recipient_verified_at',recipient_verified,
 'purchase_epoch',i.purchase_epoch,'price_nano',i.price_nano::text,'reserve_nano',i.reserve_nano::text,'fee_bps',i.fee_bps,'policy_revision',i.policy_revision,
 'expires_at',i.expires_at,'asset_commitment',r.asset_commitment,'admission_address',r.admission_address,'code_hash',r.code_hash,'data_hash',r.data_hash,
 'registry_network',r.network_global_id,'payment_enabled',false,'may_broadcast',false);
end $fn$;
revoke all on function public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text) to service_role;
commit;
