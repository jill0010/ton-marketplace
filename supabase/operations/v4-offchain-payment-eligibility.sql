begin;
-- P3.2 dormant review candidate. No signature, payable quote or reservation.
-- Narrow private auth lookup: no broad auth schema/table grant and no client RPC.
create function v4_channel_admin_private.eligibility_session_exists(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns boolean language sql volatile security definer set search_path='' as $fn$
 select exists(select 1 from auth.sessions s
 join public.v4_telegram_identities t on t.session_id=s.id and t.actor=s.user_id
 where s.id=p_session and s.user_id=p_actor and (s.not_after is null or s.not_after>clock_timestamp())
 and t.telegram_id=p_id and t.verified_at=p_verified_at and t.expires_at>clock_timestamp())
$fn$;
revoke all on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) to service_role;
create function public.v4_offchain_eligibility_snapshot(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_epoch uuid,p_price text
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; c public.v4_offchain_channels%rowtype;
 r public.v4_offchain_admission_registry%rowtype; j jsonb; recipient public.v4_telegram_identities%rowtype; wallet_expiry timestamptz; wallet_count bigint;
begin
 if p_epoch is null or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' then return null;end if;
 if not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return null;end if;
 j:=public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,p_intent);
 if j is null or j->>'status' is distinct from 'prepared' then return null;end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id;
 if not found or i.purchase_epoch is distinct from p_epoch or i.price_nano::text is distinct from p_price or i.recipient_telegram_id is null then return null;end if;
 select count(*),min(w.proof_expires_at) into wallet_count,wallet_expiry from public.get_current_ton_wallet_identity(p_actor) w
 where w.network='-239' and w.proof_expires_at>clock_timestamp() and w.wallet_address=i.buyer_wallet;
 if wallet_count<>1 then return null;end if;
 select * into c from public.v4_offchain_channels where chat_id=i.chat_id;
 if not found or c.state is distinct from 'listed' or c.purchase_epoch is distinct from i.purchase_epoch or c.username is distinct from i.username
 or c.seller_telegram_id is distinct from i.seller_telegram_id or c.payout_wallet is distinct from i.seller_wallet or c.price_nano is distinct from i.price_nano
 or c.chat_type not in ('channel','supergroup') then return null;end if;
 select * into r from public.v4_offchain_admission_registry where chat_id=i.chat_id;
 if not found or r.network_global_id<>-3 then return null;end if;
 -- Require recent verified recipient login; not arbitrary Telegram username lookup.
 -- Conflicting recent names fail closed; old confirmations alone are insufficient.
 select t.* into recipient from public.v4_telegram_identities t
 where t.telegram_id=i.recipient_telegram_id and t.expires_at>clock_timestamp()
 and t.verified_at between clock_timestamp()-interval '5 minutes' and clock_timestamp()
 and lower(t.username)=i.recipient_username
 and v4_channel_admin_private.eligibility_session_exists(t.actor,t.session_id,t.telegram_id,t.verified_at)
 and (i.recipient_telegram_id<>p_id or (t.actor=p_actor and t.session_id=p_session))
 order by t.verified_at desc,t.session_id limit 1;
 if not found or exists(select 1 from public.v4_telegram_identities t
 where t.telegram_id=i.recipient_telegram_id and t.expires_at>clock_timestamp()
 and t.verified_at>=clock_timestamp()-interval '5 minutes' and lower(t.username) is distinct from i.recipient_username) then return null;end if;
 if public.v4_offchain_intent_status(i.id) is distinct from 'prepared' then return null;end if;
 -- Private internal snapshot; never return this object to client.
 return jsonb_build_object('intent_id',i.id,'chat_id',i.chat_id,'chat_type',c.chat_type,'username',i.username,'seller_id',i.seller_telegram_id,
 'seller_wallet',i.seller_wallet,'buyer_id',i.buyer_telegram_id,'buyer_wallet',i.buyer_wallet,
 'buyer_session',p_session,'buyer_verified_at',p_verified_at,'buyer_wallet_expires_at',wallet_expiry,
 'recipient_id',i.recipient_telegram_id,'recipient_username',i.recipient_username,'recipient_verified_at',recipient.verified_at,'recipient_session',recipient.session_id,
 'purchase_epoch',i.purchase_epoch,'price_nano',i.price_nano::text,'reserve_nano',i.reserve_nano::text,'fee_bps',i.fee_bps,'policy_revision',i.policy_revision,
 'expires_at',i.expires_at,'asset_commitment',r.asset_commitment,'admission_address',r.admission_address,'code_hash',r.code_hash,'data_hash',r.data_hash,
 'registry_network',r.network_global_id,'payment_enabled',false,'may_broadcast',false);
end $fn$;
revoke all on function public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text) to service_role;
-- Short-lived internal review receipt, not an authorization or a business lock.
create table public.v4_offchain_eligibility_reviews(
 id uuid primary key default gen_random_uuid(),
 intent_id uuid not null references public.v4_offchain_purchase_intents(id) on delete restrict,
 buyer_actor uuid not null, buyer_session uuid not null, buyer_id text not null, buyer_verified_at timestamptz not null,
 purchase_epoch uuid not null, price_nano text not null,
 snapshot jsonb not null, observed_at timestamptz not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null, consumed_at timestamptz,
 check(expires_at>created_at and expires_at<=created_at+interval '30 seconds'),
 check(consumed_at is null or consumed_at between created_at and expires_at)
);
create index v4_offchain_review_expiry on public.v4_offchain_eligibility_reviews(expires_at);
alter table public.v4_offchain_eligibility_reviews enable row level security;
revoke all on public.v4_offchain_eligibility_reviews from public,anon,authenticated,service_role;
grant select,insert on public.v4_offchain_eligibility_reviews to service_role;
grant update(consumed_at) on public.v4_offchain_eligibility_reviews to service_role;

create function public.v4_offchain_issue_eligibility_review(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_epoch uuid,p_price text,p_snapshot jsonb,p_observed_at timestamptz
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare current_snapshot jsonb; ts timestamptz; deadline timestamptz; review_id uuid;
begin
 if p_snapshot is null or p_observed_at is null or p_observed_at>clock_timestamp() or p_observed_at<=clock_timestamp()-interval '30 seconds' then return null;end if;
 current_snapshot:=public.v4_offchain_eligibility_snapshot(p_actor,p_session,p_id,p_verified_at,p_intent,p_epoch,p_price);
 if current_snapshot is null or current_snapshot is distinct from p_snapshot then return null;end if;
 ts:=clock_timestamp();
 deadline:=least(p_observed_at+interval '30 seconds',ts+interval '30 seconds',(current_snapshot->>'expires_at')::timestamptz,(current_snapshot->>'buyer_wallet_expires_at')::timestamptz,(current_snapshot->>'recipient_verified_at')::timestamptz+interval '5 minutes');
 if deadline<=ts then return null;end if;
 insert into public.v4_offchain_eligibility_reviews(intent_id,buyer_actor,buyer_session,buyer_id,buyer_verified_at,purchase_epoch,price_nano,snapshot,observed_at,created_at,expires_at)
 values(p_intent,p_actor,p_session,p_id,p_verified_at,p_epoch,p_price,current_snapshot,p_observed_at,ts,deadline) returning id into review_id;
 return jsonb_build_object('review_id',review_id,'expires_at',deadline,'payment_enabled',false,'may_sign',false,'may_broadcast',false);
end $fn$;

-- Internal service-only consumption. No client action, signing or send.
-- Serialize ONLY this review row; no asset lock and no exclusive buyer intent.
create function public.v4_offchain_consume_eligibility_review(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid
) returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; current_snapshot jsonb; ts timestamptz;
begin
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at for update;
 if not found or r.consumed_at is not null or r.expires_at<=clock_timestamp() then return false;end if;
 current_snapshot:=public.v4_offchain_eligibility_snapshot(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano);
 if current_snapshot is null or current_snapshot is distinct from r.snapshot then return false;end if;
 ts:=clock_timestamp();
 if r.expires_at<=ts then return false;end if;
 update public.v4_offchain_eligibility_reviews set consumed_at=ts where id=r.id and consumed_at is null;
 return found;
end $fn$;
revoke all on function public.v4_offchain_issue_eligibility_review(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb,timestamptz),public.v4_offchain_consume_eligibility_review(uuid,uuid,text,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.v4_offchain_issue_eligibility_review(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb,timestamptz),public.v4_offchain_consume_eligibility_review(uuid,uuid,text,timestamptz,uuid) to service_role;
commit;
