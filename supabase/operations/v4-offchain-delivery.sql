begin;
-- Separate lifecycle, not a payment-admission RPC. Only the database owner can
-- insert a funded record until a reviewed independently-finalized adapter exists.
create table public.v4_offchain_delivery(
 order_id uuid primary key references public.v4_offchain_orders(id),
 chat_id text not null references public.v4_offchain_channels(chat_id),
 network_global_id integer not null check(network_global_id=-3),
 vault text not null unique check(vault ~ '^0:[0-9a-f]{64}$'),
 payment_tx_hash text not null unique check(payment_tx_hash ~ '^[0-9a-f]{64}$'),
 payment_evidence_hash text not null check(payment_evidence_hash ~ '^[0-9a-f]{64}$'),
 funded_at timestamptz not null,
 state text not null default 'awaiting_delivery' check(state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed')),
 cancellation_requested_at timestamptz,
 cancellation_notice_at timestamptz,
 observed_at timestamptz,
 observation text check(observation in ('recipient_owner','seller_owner','other_owner','unknown')),
 revision uuid not null default gen_random_uuid(),
 check(cancellation_notice_at is null or cancellation_requested_at is not null and cancellation_notice_at>=cancellation_requested_at)
);
-- No release of the lock until a future verified payout/refund reconciliation.
create unique index v4_offchain_delivery_channel on public.v4_offchain_delivery(chat_id);
create table public.v4_offchain_delivery_notices(
 order_id uuid not null references public.v4_offchain_delivery(order_id),
 kind text not null check(kind in ('delivery','cancel')),
 created_at timestamptz not null default clock_timestamp(),
 sent_at timestamptz,
 lease_id uuid,
 lease_until timestamptz,
 attempts integer not null default 0,
 primary key(order_id,kind)
);
create index v4_offchain_delivery_due on public.v4_offchain_delivery(observed_at nulls first);
alter table public.v4_offchain_delivery enable row level security;
alter table public.v4_offchain_delivery_notices enable row level security;
revoke all on public.v4_offchain_delivery,public.v4_offchain_delivery_notices from public,anon,authenticated,service_role;
grant select,update on public.v4_offchain_delivery to service_role;
grant select,insert,update on public.v4_offchain_delivery_notices to service_role;
-- Independent recipient verifies their current Telegram identity, not a client
-- supplied numeric ID. The order UUID is shared privately by the buyer.
create function public.v4_offchain_bind_recipient(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare u text;
begin
 select lower(username) into u from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found or u is null then return false;end if;
 update public.v4_offchain_orders o set recipient_telegram_id=p_id
 where o.id=p_order and o.state='reserved' and o.expires_at>clock_timestamp()
 and o.recipient_username=u and o.seller_telegram_id<>p_id
 and (o.recipient_telegram_id is null or o.recipient_telegram_id=p_id)
 and not exists(select 1 from public.v4_offchain_delivery d where d.order_id=o.id);
 return found;
end $$;
-- Future admission must atomically insert the delivery row and close the
-- listing under a channel row lock; protect even against seller relisting.
create function public.v4_offchain_guard_delivery_listing()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.state='listed' and exists(select 1 from public.v4_offchain_delivery d where d.chat_id=new.chat_id) then raise exception 'Channel locked for delivery';end if;
 return new;
end $$;
create trigger v4_offchain_guard_delivery_listing before insert or update on public.v4_offchain_channels
for each row execute function public.v4_offchain_guard_delivery_listing();
create function public.v4_offchain_request_delivery_cancel(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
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
 where o.buyer_telegram_id=p_id and (x.cancellation_requested_at at time zone 'Asia/Shanghai')::date=(clock_timestamp() at time zone 'Asia/Shanghai')::date;
 if n>=10 then return false;end if;
 update public.v4_offchain_delivery set state='cancel_review',cancellation_requested_at=clock_timestamp(),revision=gen_random_uuid(),observed_at=null where order_id=p_order;
 insert into public.v4_offchain_delivery_notices(order_id,kind) values(p_order,'cancel') on conflict do nothing;
 return true;
end $$;
create function public.v4_offchain_delivery_due()
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from
 (select d.order_id,d.chat_id,d.revision,o.username,o.seller_telegram_id,o.recipient_telegram_id
 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 where d.state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed') and (d.observed_at is null or d.observed_at<now()-interval '1 minute')
 order by d.observed_at nulls first,d.order_id limit 4)x
$$;
create function public.v4_offchain_delivery_observe(p_order uuid,p_revision uuid,p_result text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_result is null or p_result not in ('recipient_owner','seller_owner','other_owner','unknown') then return false;end if;
 update public.v4_offchain_delivery set
 state=case
  when p_result='recipient_owner' then 'delivery_review'
  when p_result='seller_owner' and state in ('cancel_review','refund_review') and cancellation_notice_at<=clock_timestamp()-interval '1 hour' then 'refund_review'
  when p_result='seller_owner' and state in ('awaiting_delivery','cancel_review') then state
  else 'disputed' end,
 observed_at=clock_timestamp(),observation=p_result,revision=gen_random_uuid()
 where order_id=p_order and revision=p_revision;
 return found;
end $$;
-- Lease messages, not money. Do not send stale delivery instructions after
-- cancellation or when ownership is disputed. At-least-once delivery only.
create function public.v4_offchain_claim_notice()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare n public.v4_offchain_delivery_notices%rowtype; payload jsonb;
begin
 select q.* into n from public.v4_offchain_delivery_notices q join public.v4_offchain_delivery d on d.order_id=q.order_id
 where q.sent_at is null and q.attempts<10 and (q.lease_until is null or q.lease_until<clock_timestamp())
 and ((q.kind='delivery' and d.state='awaiting_delivery' and d.observation='seller_owner' and d.observed_at>clock_timestamp()-interval '2 minutes') or (q.kind='cancel' and d.state='cancel_review'))
 order by q.created_at for update of q skip locked limit 1;
 if not found then return null;end if;
 update public.v4_offchain_delivery_notices set lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '2 minutes',attempts=attempts+1
 where order_id=n.order_id and kind=n.kind returning * into n;
 select jsonb_build_object('order_id',n.order_id,'kind',n.kind,'lease_id',n.lease_id,'seller_id',o.seller_telegram_id,'username',o.username,'recipient',o.recipient_username)
 into payload from public.v4_offchain_orders o where o.id=n.order_id;
 return payload;
end $$;
create function public.v4_offchain_finish_notice(p_order uuid,p_kind text,p_lease uuid,p_sent boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 -- Lock delivery before notice to match cancellation transaction lock order.
 perform 1 from public.v4_offchain_delivery where order_id=p_order for update;
 if not found then return false;end if;
 update public.v4_offchain_delivery_notices set sent_at=case when p_sent then clock_timestamp() else null end,
 lease_id=null,lease_until=case when p_sent then null else clock_timestamp()+interval '5 minutes' end
 where order_id=p_order and kind=p_kind and lease_id=p_lease and sent_at is null;
 if not found then return false;end if;
 if p_sent and p_kind='cancel' then
  update public.v4_offchain_delivery set cancellation_notice_at=clock_timestamp(),revision=gen_random_uuid() where order_id=p_order and state='cancel_review' and cancellation_notice_at is null;
 end if;
 return true;
end $$;
create or replace function public.v4_offchain_order_snapshot(p_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select o.id,o.chat_id,o.username,o.recipient_username,o.recipient_telegram_id is not null as recipient_verified,
 o.price_nano::text as price_nano,o.reserve_nano::text as reserve_nano,o.fee_bps,
 case when d.order_id is not null then d.state when o.state='reserved' and o.expires_at<=now() then 'expired' else o.state end as state,
 o.created_at,o.expires_at,case when o.buyer_telegram_id=p_id then 'buyer' else 'seller' end as side,
 d.funded_at,d.cancellation_requested_at,d.cancellation_notice_at,d.observed_at
 from public.v4_offchain_orders o left join public.v4_offchain_delivery d on d.order_id=o.id
 where o.buyer_telegram_id=p_id or o.seller_telegram_id=p_id order by o.created_at desc,o.id limit 100)x
$$;
-- A funded order can never be treated as an unpaid cancellation.
create or replace function public.v4_offchain_cancel_reservation(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then return false;end if;
 update public.v4_offchain_orders o set state=case when o.expires_at<=clock_timestamp() then 'expired' else 'cancelled' end,ended_at=clock_timestamp()
 where o.id=p_order and o.buyer_telegram_id=p_id and o.state='reserved' and not exists(select 1 from public.v4_offchain_delivery d where d.order_id=o.id);
 return found;
end $$;
revoke all on function public.v4_offchain_bind_recipient(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_guard_delivery_listing(),public.v4_offchain_request_delivery_cancel(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_delivery_due(),public.v4_offchain_delivery_observe(uuid,uuid,text),public.v4_offchain_claim_notice(),public.v4_offchain_finish_notice(uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.v4_offchain_bind_recipient(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_guard_delivery_listing(),public.v4_offchain_request_delivery_cancel(uuid,uuid,text,timestamptz,uuid),public.v4_offchain_delivery_due(),public.v4_offchain_delivery_observe(uuid,uuid,text),public.v4_offchain_claim_notice(),public.v4_offchain_finish_notice(uuid,text,uuid,boolean) to service_role;
commit;
