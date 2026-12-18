-- REVIEW ONLY. Actual business schema in isolated CI, not production migration.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
-- Narrow boolean helper. No broad identity table grant to service_role.
grant select(actor,session_id,telegram_id,revision,closed_at),update(closed_at) on v4_channel_admin_private.r5_session_guard to r5_native_owner;
create policy r5_native_guard_read on v4_channel_admin_private.r5_session_guard for select to r5_native_owner using(true);
create policy r5_native_guard_lock_only on v4_channel_admin_private.r5_session_guard for update to r5_native_owner using(true) with check(false);
create function v4_channel_admin_private.r5_business_identity_live(a uuid,s uuid,i text,r timestamptz) returns boolean
language plpgsql volatile security definer set search_path='' as $fn$
begin
 if a is null or s is null or i is null or r is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(a::text||':'||s::text,0));
 if not v4_channel_admin_private.r5_auth_session_live(a,s) then return false;end if;
 perform 1 from v4_channel_admin_private.r5_session_guard g where g.actor=a and g.session_id=s and g.telegram_id=i and g.revision=r and g.closed_at is null for share;
 if not found then return false;end if;
 return coalesce(v4_channel_admin_private.eligibility_session_exists(a,s,i,r),false) and v4_channel_admin_private.r5_auth_session_live(a,s);
end $fn$;
alter function v4_channel_admin_private.r5_business_identity_live(uuid,uuid,text,timestamptz) owner to r5_native_owner;
revoke all on function v4_channel_admin_private.r5_business_identity_live(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.r5_business_identity_live(uuid,uuid,text,timestamptz) to service_role;

-- Exact source: supabase/operations/v4-offchain-purchase-intents.sql blob 2acd557626892f3ee36b40ce20403e1e2fb161f1; only identity predicate changed.
create or replace function public.v4_offchain_read_intent(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid)
returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; w text; st text;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id;
 if not found then return null;end if;
 select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
 if w is distinct from i.buyer_wallet then raise exception 'Verified wallet required';end if;
 st:=public.v4_offchain_intent_status(i.id);
 return jsonb_build_object('id',i.id,'chat_id',i.chat_id,'purchase_epoch',i.purchase_epoch,'username',i.username,'recipient_username',i.recipient_username,'recipient_verified',i.recipient_telegram_id is not null,'price_nano',i.price_nano::text,'reserve_nano',i.reserve_nano::text,'fee_bps',i.fee_bps,'expires_at',i.expires_at,'status',st,'payment_enabled',false,'may_broadcast',false);
end $fn$;

-- Exact source: supabase/operations/v4-offchain-payment-attempts.sql blob 1e3274efe3c8477eb7bfc48a35f3eade7575bf1c; only identity predicate changed.
create or replace function public.v4_offchain_read_payment_attempt(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return null;end if;
 select jsonb_build_object('attempt_id',a.attempt_id,'review_id',a.review_id,'intent_id',a.intent_id,'state',coalesce(e.outcome,'outcome_unknown'),'result_recorded',e.attempt_id is not null,'payment_confirmed',false,'payment_enabled',false,'may_retry',false,'may_broadcast',false)
 into result from public.v4_offchain_payment_attempts a left join public.v4_offchain_payment_attempt_results e using(attempt_id)
 where a.intent_id=p_intent and a.buyer_actor=p_actor and a.buyer_id=p_id;
 return result;
end $fn$;

-- Exact source: supabase/operations/v4-offchain-payment-attempts.sql blob 1e3274efe3c8477eb7bfc48a35f3eade7575bf1c; only identity predicate changed.
create or replace function public.v4_offchain_list_payment_attempts(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,18}$' or not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return null;end if;
 select coalesce(jsonb_agg(q.item order by q.claimed_at desc,q.attempt_id),'[]'::jsonb) into result from (
  select a.claimed_at,a.attempt_id,jsonb_build_object('attempt_id',a.attempt_id,'intent_id',a.intent_id,'state',coalesce(e.outcome,'outcome_unknown'),'result_recorded',e.attempt_id is not null,'payment_confirmed',false,'payment_enabled',false,'may_retry',false,'may_broadcast',false) item
  from public.v4_offchain_payment_attempts a join public.v4_offchain_purchase_intents i on i.id=a.intent_id
  left join public.v4_offchain_payment_attempt_results e using(attempt_id)
  where a.buyer_actor=p_actor and a.buyer_id=p_id and i.buyer_actor=p_actor and i.buyer_telegram_id=p_id and i.chat_id=p_chat
  order by a.claimed_at desc,a.attempt_id limit 21
 ) q;
 return result;
end $fn$;


-- Original public RPC ACLs and invoker semantics remain unchanged.
commit;
