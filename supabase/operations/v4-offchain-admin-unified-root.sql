begin;
-- Apply only after all reviewed channel admin modules and group compatibility.
do $pre$ begin
 if to_regprocedure('public.v4_ops_legacy_root_access(boolean)') is null then raise exception 'Unified root admission missing';end if;
 if to_regclass('private.v4_offchain_group_trade_policy') is null then raise exception 'Group compatibility missing';end if;
 if (select enabled from private.v4_offchain_group_trade_policy where singleton) then raise exception 'Close group intake before integration';end if;
end $pre$;
create or replace function v4_channel_admin_private.require_admin()
returns uuid language plpgsql stable security invoker set search_path='' as $fn$
begin
 if auth.uid() is null or public.v4_ops_legacy_root_access(false) is distinct from true then
  raise exception 'Administrator required' using errcode='42501';
 end if;
 return auth.uid();
end $fn$;
-- Only named non-executing operational actions use the existing signed-root
-- admission. Financial execution/arbitration/agreements retain require_aal2.
create or replace function v4_channel_admin_private.require_operator_step()
returns uuid language plpgsql stable security invoker set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_admin();
begin
 if public.v4_ops_legacy_root_access(true) is distinct from true then
  raise exception 'Fresh administrator verification required' using errcode='42501';
 end if;
 return a;
end $fn$;
revoke all on function v4_channel_admin_private.require_operator_step() from public,anon,authenticated,service_role;

create or replace function v4_channel_admin_private.add_note(p_order uuid,p_request uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a uuid:=v4_channel_admin_private.require_operator_step(); existing v4_channel_admin_private.notes%rowtype;
begin
 if p_order is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid audit note'; end if;
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 if v4_channel_admin_private.require_operator_step() is distinct from a then raise exception 'Administrator changed' using errcode='42501';end if;
 insert into v4_channel_admin_private.notes(request_id,order_id,actor,reason) values(p_request,p_order,a,btrim(p_reason)) on conflict(request_id) do nothing;
 select * into strict existing from v4_channel_admin_private.notes where request_id=p_request;
 if existing.order_id is distinct from p_order or existing.actor is distinct from a or existing.reason is distinct from btrim(p_reason) then raise exception 'Request conflict';end if;
 return true;
end $$;
create or replace function v4_channel_admin_private.set_restriction(p_scope text,p_operation text,p_hours integer,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step(); existing v4_channel_admin_private.control_audit%rowtype; t timestamptz; expiry timestamptz;
begin
 if p_scope is null or not(p_scope in ('listing','checkout','all_intake') or p_scope ~ '^channel:-[1-9][0-9]{0,19}$' or p_scope ~ '^seller:[1-9][0-9]{0,19}$')
 or p_operation is null or p_operation not in ('restrict','release') or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000
 or p_hours is null or p_hours not in (0,24,72,168) or (p_hours<>0 and (p_scope not like 'seller:%' or p_operation<>'restrict')) then raise exception 'Invalid restriction';end if;
 -- Lock a channel before the global gate to preserve channel -> gate lock order.
 if p_scope like 'channel:%' then
  perform 1 from public.v4_offchain_channels where chat_id=substring(p_scope from 9) for update;
  if not found then raise exception 'Unknown channel';end if;
 elsif p_scope like 'seller:%' then
  -- Retain a concrete seller row through the gate. Same channel -> gate lock order.
  perform 1 from public.v4_offchain_channels where seller_telegram_id=substring(p_scope from 8) order by chat_id limit 1 for share;
  if not found then raise exception 'Unknown seller';end if;
 end if;
 perform pg_catalog.pg_advisory_xact_lock(41967);
 if v4_channel_admin_private.require_operator_step() is distinct from a then raise exception 'Administrator changed' using errcode='42501';end if;
 if p_scope like 'seller:%' and not exists(select 1 from public.v4_offchain_channels where seller_telegram_id=substring(p_scope from 8)) then raise exception 'Unknown seller';end if;
 t:=clock_timestamp();
 select * into existing from v4_channel_admin_private.control_audit where request_id=p_request;
 if found then
  if row(existing.actor,existing.scope,existing.operation,existing.duration_hours,existing.reason) is distinct from row(a,p_scope,p_operation,p_hours,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 expiry:=case when p_hours=0 then null else t+make_interval(hours=>p_hours) end;
 if p_operation='restrict' then
  insert into v4_channel_admin_private.restrictions(scope,expires_at,reason,actor,created_at)
  select s,expiry,btrim(p_reason),a,t from unnest(case when p_scope='all_intake' then array['listing','checkout'] else array[p_scope] end) s
  on conflict(scope) do update set expires_at=excluded.expires_at,reason=excluded.reason,actor=excluded.actor,created_at=excluded.created_at;
  if p_scope like 'channel:%' then
   update public.v4_offchain_channels set state='delisted',reason='admin_delisted',revision=gen_random_uuid(),updated_at=t
   where chat_id=substring(p_scope from 9) and state='listed';
  end if;
 else
  delete from v4_channel_admin_private.restrictions where scope=any(case when p_scope='all_intake' then array['listing','checkout'] else array[p_scope] end);
 end if;
 insert into v4_channel_admin_private.control_audit values(p_request,a,p_scope,p_operation,p_hours,btrim(p_reason),t);
 return true;
end $fn$;
create or replace function v4_channel_admin_private.request_review(p_order uuid,p_operation text,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step(); existing v4_channel_admin_private.review_requests%rowtype; st text;
begin
 if p_order is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 or p_operation is null or p_operation not in ('recheck','freeze_review','unfreeze_review','refund_review','settlement_review','extend_review','distribution_review','compensation_review') then raise exception 'Invalid review';end if;
 -- Order and delivery follow the same lock order as reviewed dispatch.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Unknown order';end if;
 perform 1 from public.v4_offchain_delivery where order_id=p_order for update;
 if v4_channel_admin_private.require_operator_step() is distinct from a then raise exception 'Administrator changed' using errcode='42501';end if;
 select * into existing from v4_channel_admin_private.review_requests where request_id=p_request;
 if found then
  if row(existing.actor,existing.order_id,existing.operation,existing.reason) is distinct from row(a,p_order,p_operation,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 select coalesce(d.state,o.state) into st from public.v4_offchain_orders o left join public.v4_offchain_delivery d on d.order_id=o.id where o.id=p_order;
 if not found then raise exception 'Unknown order';end if;
 if p_operation not in ('recheck','compensation_review') and st not in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed') then raise exception 'Order is not an open funded delivery';end if;
 insert into v4_channel_admin_private.review_requests values(p_request,p_order,a,p_operation,btrim(p_reason),clock_timestamp());
 return true;
end $fn$;
create or replace function v4_channel_admin_private.decide_appeal(p_order uuid,p_appeal uuid,p_request uuid,p_outcome text,p_message text)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step(); old v4_channel_admin_private.appeal_decisions%rowtype;
begin
 if p_order is null or p_appeal is null or p_request is null or p_outcome is null or p_outcome not in ('accepted','rejected') or p_message is null or length(btrim(p_message)) not between 5 and 2000 then raise exception 'Invalid decision';end if;
 -- Lock parent first, then exact child. Do not disclose another order's appeal.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 perform 1 from v4_channel_admin_private.appeals where id=p_appeal and order_id=p_order for update;
 if not found then raise exception 'Review order mismatch' using errcode='42501';end if;
 select * into old from v4_channel_admin_private.appeal_decisions where appeal_id=p_appeal;
 if found then
  if row(old.request_id,old.actor,old.outcome,old.message) is distinct from row(p_request,a,p_outcome,btrim(p_message)) then raise exception 'Appeal already decided';end if;
  return true;
 end if;
 insert into v4_channel_admin_private.appeal_decisions(appeal_id,request_id,actor,outcome,message) values(p_appeal,p_request,a,p_outcome,btrim(p_message));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.record_fault(p_order uuid,p_verdict text,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step(); seller text; old v4_channel_admin_private.fault_events%rowtype;
begin
 if p_order is null or p_request is null or p_verdict is null or p_verdict not in ('seller_fault','no_seller_fault') or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid verdict';end if;
 perform pg_catalog.pg_advisory_xact_lock(41967);
 select o.seller_telegram_id into seller from public.v4_offchain_orders o
 join public.v4_offchain_delivery d on d.order_id=o.id
 join public.v4_offchain_testnet_refunds r on r.order_id=o.id and r.vault=d.vault
 where o.id=p_order and o.state='refunded' and d.state='refunded' and r.network_global_id=-3;
 if not found then raise exception 'Verified terminal refund required';end if;
 select * into old from v4_channel_admin_private.fault_events where request_id=p_request;
 if found then
  if row(old.order_id,old.actor,old.verdict,old.reason) is distinct from row(p_order,a,p_verdict,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 insert into v4_channel_admin_private.fault_events(request_id,order_id,seller_id,actor,verdict,reason) values(p_request,p_order,seller,a,p_verdict,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.set_reputation_policy(p_enforce boolean,p_display boolean,p_days integer,p_24 integer,p_72 integer,p_168 integer,p_indef integer,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step(); j jsonb; old v4_channel_admin_private.reputation_audit%rowtype;
begin
 if p_enforce is null or p_display is null or p_days is null or p_24 is null or p_72 is null or p_168 is null or p_indef is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid policy';end if;
 j:=jsonb_build_object('pilot_enforce',p_enforce,'public_display',p_display,'window_days',p_days,'threshold_24',p_24,'threshold_72',p_72,'threshold_168',p_168,'threshold_indef',p_indef);
 perform pg_catalog.pg_advisory_xact_lock(41967);
 select * into old from v4_channel_admin_private.reputation_audit where request_id=p_request;
 if found then
  if row(old.actor,old.settings,old.reason) is distinct from row(a,j,btrim(p_reason)) then raise exception 'Request conflict';end if;
  return true;
 end if;
 update v4_channel_admin_private.reputation_policy set pilot_enforce=p_enforce,public_display=p_display,window_days=p_days,threshold_24=p_24,threshold_72=p_72,threshold_168=p_168,threshold_indef=p_indef where singleton;
 insert into v4_channel_admin_private.reputation_audit(request_id,actor,settings,reason) values(p_request,a,j,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.set_trade_policy(p_min text,p_fee integer,p_revision uuid,p_reason text,p_request uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step(); p v4_channel_admin_private.trade_policy%rowtype; old v4_channel_admin_private.trade_policy_audit%rowtype; j jsonb;
begin
 if p_min is null or p_min !~ '^[1-9][0-9]{0,17}$' or p_fee is null or p_fee not between 0 and 500 or p_revision is null or p_request is null or p_reason is null or length(btrim(p_reason)) not between 5 and 1000 then raise exception 'Invalid trade policy';end if;
 perform pg_catalog.pg_advisory_xact_lock(41967);
 select * into old from v4_channel_admin_private.trade_policy_audit where request_id=p_request;
 if found then
  if old.actor is distinct from a or old.new_policy->>'min_price_nano' is distinct from p_min or (old.new_policy->>'fee_bps')::integer is distinct from p_fee or old.old_policy->>'revision' is distinct from p_revision::text or old.reason is distinct from btrim(p_reason) then raise exception 'Request conflict';end if;
  return true;
 end if;
 select * into strict p from v4_channel_admin_private.trade_policy where singleton for update;
 if p.revision is distinct from p_revision then raise exception 'Trade policy changed; refresh';end if;
 update v4_channel_admin_private.trade_policy set min_price_nano=p_min::bigint,fee_bps=p_fee,revision=gen_random_uuid() where singleton
 returning jsonb_build_object('min_price_nano',min_price_nano::text,'fee_bps',fee_bps,'revision',revision) into j;
 insert into v4_channel_admin_private.trade_policy_audit(request_id,actor,old_policy,new_policy,reason) values(p_request,a,jsonb_build_object('min_price_nano',p.min_price_nano::text,'fee_bps',p.fee_bps,'revision',p.revision),j,btrim(p_reason));
 return true;
end $fn$;
create or replace function v4_channel_admin_private.snapshot(p_kind text,p_filter text,p_query text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; q text:=lower(btrim(coalesce(p_query,'')));
begin
 perform v4_channel_admin_private.require_admin();
 if p_kind is null or p_kind not in ('orders','channels') or p_offset is null or p_offset<0 or p_offset>1000000 or length(q)>128 or p_filter is null or length(p_filter)>40 then
  raise exception 'Invalid query';
 end if;
 if p_kind='channels' then
  select coalesce(jsonb_agg(to_jsonb(x) order by x.updated_at desc,x.chat_id),'[]'::jsonb) into result from (
   select c.chat_id,c.username,c.title,c.chat_type,c.state,c.seller_telegram_id,c.price_nano::text,c.checked_at,c.updated_at,c.reason
   from public.v4_offchain_channels c
   where (p_filter='all' or c.state=p_filter) and (q='' or strpos(lower(concat_ws(' ',c.chat_id,c.username,c.title,c.seller_telegram_id)),q)>0)
   order by c.updated_at desc,c.chat_id limit 51 offset p_offset
  ) x;
 else
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result from (
   select o.id,o.chat_id,o.username,o.buyer_telegram_id,o.seller_telegram_id,o.recipient_username,o.recipient_telegram_id,
   o.buyer_wallet,o.seller_wallet,o.price_nano::text,o.reserve_nano::text,o.fee_bps,o.created_at,o.expires_at,
   coalesce(d.state,case when o.state='reserved' and o.expires_at<=now() then 'expired' else o.state end) as state,
   d.network_global_id,d.vault,d.payment_tx_hash,d.payment_evidence_hash,d.funded_at,d.observation,d.observed_at,
   d.cancellation_requested_at,d.cancellation_notice_at,d.recipient_seen_at,
   v.outcome as v2_outcome,v.dispatch_tx_hash as v2_dispatch_tx_hash,v.evidence_hash as v2_evidence_hash,v.closed_at as v2_closed_at,v.evidence->'receipts' as v2_receipts,
   s.dispatch_tx_hash as settlement_tx_hash,s.seller_tx_hash,s.buyer_tx_hash as settlement_buyer_tx_hash,s.evidence_hash as settlement_evidence_hash,s.settled_at,
   r.dispatch_tx_hash as refund_tx_hash,r.buyer_tx_hash as refund_buyer_tx_hash,r.evidence_hash as refund_evidence_hash,r.refunded_at,
   (exists(select 1 from v4_channel_admin_private.appeals a where a.order_id=o.id and not exists(select 1 from v4_channel_admin_private.appeal_decisions k where k.appeal_id=a.id))) as has_pending_appeal,
   (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner')))) as needs_review
   from public.v4_offchain_orders o left join public.v4_offchain_delivery d on d.order_id=o.id
   left join public.v4_offchain_testnet_settlements s on s.order_id=o.id
   left join public.v4_offchain_testnet_refunds r on r.order_id=o.id
   left join v4_channel_admin_private.v2_receipts v on v.order_id=o.id
   where (p_filter='all' or (p_filter='appeals' and exists(select 1 from v4_channel_admin_private.appeals a where a.order_id=o.id and not exists(select 1 from v4_channel_admin_private.appeal_decisions k where k.appeal_id=a.id))) or (p_filter='exceptions' and (d.state in ('disputed','delivery_review','refund_review','cancel_review') or
    (d.state='awaiting_delivery' and (d.observed_at is null or d.observed_at<now()-interval '5 minutes' or d.observation in ('unknown','other_owner'))))) or
    p_filter=coalesce(d.state,case when o.state='reserved' and o.expires_at<=now() then 'expired' else o.state end))
   and (q='' or strpos(lower(concat_ws(' ',o.id::text,o.chat_id,o.username,o.buyer_telegram_id,o.seller_telegram_id,o.recipient_username,o.buyer_wallet,o.seller_wallet,d.vault,d.payment_tx_hash,s.dispatch_tx_hash,r.dispatch_tx_hash,v.dispatch_tx_hash)),q)>0)
   order by o.created_at desc,o.id limit 51 offset p_offset
  ) x;
 end if;
 return jsonb_build_object('items',result,'observed_at',now());
end $$;
create or replace function public.v4_offchain_catalog(p_chat text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select c.chat_id,c.username,c.title,c.chat_type,c.price_nano::text as price_nano,c.checked_at,
 (v4_channel_admin_private.blocked('checkout',c.chat_id,c.seller_telegram_id) or exists(select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state='reserved' and o.expires_at>now())) as reserved
 from public.v4_offchain_channels c
 where (c.chat_type='channel' or public.v4_offchain_group_trade_enabled()) and c.state='listed' and c.checked_at>now()-interval '3 minutes'
 and c.price_nano>=v4_channel_admin_private.minimum_price()
 and not v4_channel_admin_private.blocked(null,c.chat_id,c.seller_telegram_id)
 and (p_chat is null or c.chat_id=p_chat)
 order by c.chat_id limit 50 offset greatest(0,least(coalesce(p_offset,0),10000)))x
$fn$;
-- Existing function ACLs survive CREATE OR REPLACE. No money-path grants added.
commit;
