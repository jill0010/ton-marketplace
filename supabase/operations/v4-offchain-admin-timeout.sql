begin;
-- Preserve the meaning of existing requests: NULL is a historical buyer
-- cancellation. A timeout is not charged to the buyer's daily quota.
alter table public.v4_offchain_delivery add column if not exists cancellation_source text check(cancellation_source in ('buyer','timeout'));
create or replace function public.v4_offchain_request_delivery_cancel(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.v4_offchain_delivery%rowtype; n integer;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41964));
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then return false;end if;
 select x.* into d from public.v4_offchain_delivery x join public.v4_offchain_orders o on o.id=x.order_id where x.order_id=p_order and o.buyer_telegram_id=p_id for update of x;
 if not found then return false;end if;
 if d.state='cancel_review' then return true;end if;
 if d.state<>'awaiting_delivery' or d.funded_at>clock_timestamp()-interval '24 hours' then return false;end if;
 select count(*) into n from public.v4_offchain_delivery x join public.v4_offchain_orders o on o.id=x.order_id
 where o.buyer_telegram_id=p_id and x.cancellation_source is distinct from 'timeout' and (x.cancellation_requested_at at time zone 'Asia/Shanghai')::date=(clock_timestamp() at time zone 'Asia/Shanghai')::date;
 if n>=10 then return false;end if;
 update public.v4_offchain_delivery set state='cancel_review',cancellation_source='buyer',cancellation_requested_at=clock_timestamp(),revision=gen_random_uuid(),observed_at=null where order_id=p_order;
 insert into public.v4_offchain_delivery_notices(order_id,kind) values(p_order,'cancel') on conflict do nothing;
 return true;
end $$;

-- Only the already-enrolled, funded Testnet order scoped by the trusted
-- observer can enter cancellation. No signing/dispatch or payment admission.
create or replace function v4_channel_admin_private.timeout_cancel(p_order uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare d public.v4_offchain_delivery%rowtype; o public.v4_offchain_orders%rowtype; t timestamptz;
begin
 select * into o from public.v4_offchain_orders where id=p_order;
 if not found or o.state<>'pilot_locked' then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(o.buyer_telegram_id,41964));
 -- Same order/delivery lock sequence as agreement approval. Serializes
 -- with voluntary cancel, ownership changes, and extension approval.
 perform 1 from public.v4_offchain_orders where id=p_order for update;
 select * into d from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(41968);
 t:=clock_timestamp();
 if d.network_global_id<>-3 or d.state<>'awaiting_delivery' or d.cancellation_requested_at is not null or d.recipient_seen_at is not null
 or d.observation is distinct from 'seller_owner' or d.observed_at is null or d.observed_at<t-interval '2 minutes' or d.observed_at>t
 or v4_channel_admin_private.delivery_deadline(p_order) is null or v4_channel_admin_private.delivery_deadline(p_order)>t
 or exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=p_order)
 or not exists(select 1 from public.v4_offchain_orders x join public.v4_offchain_testnet_pilot p on p.order_id=x.id and p.chat_id=d.chat_id
 join public.v4_offchain_testnet_payment_intents i on i.order_id=x.id and i.vault=d.vault
 where x.id=p_order and x.state='pilot_locked' and x.chat_id=d.chat_id and p.network_global_id=-3 and i.network_global_id=-3 and i.state='funded'
 and x.buyer_telegram_id=p.buyer_id and x.seller_telegram_id=p.seller_id and x.recipient_telegram_id=p.recipient_id)
 then return false;end if;
 update public.v4_offchain_delivery set state='cancel_review',cancellation_source='timeout',cancellation_requested_at=t,revision=gen_random_uuid(),observed_at=null where order_id=p_order;
 insert into public.v4_offchain_delivery_notices(order_id,kind) values(p_order,'cancel') on conflict do nothing;
 return true;
end $fn$;
create or replace function public.v4_channel_timeout_cancel(p_order uuid)
returns boolean language sql security invoker set search_path='' as $fn$ select v4_channel_admin_private.timeout_cancel(p_order) $fn$;
revoke all on function v4_channel_admin_private.timeout_cancel(uuid),public.v4_channel_timeout_cancel(uuid) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.timeout_cancel(uuid),public.v4_channel_timeout_cancel(uuid) to service_role;
commit;
