begin;
-- Independent, non-payable reservation ledger. Never treat a reservation as payment.
create table public.v4_offchain_orders(
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null,
 chat_id text not null references public.v4_offchain_channels(chat_id),
 username text not null,
 seller_telegram_id text not null,
 buyer_telegram_id text not null,
 buyer_wallet text not null check(buyer_wallet ~ '^0:[0-9a-f]{64}$'),
 seller_wallet text not null check(seller_wallet ~ '^0:[0-9a-f]{64}$'),
 recipient_username text not null check(recipient_username ~ '^[a-z0-9_]{1,32}$'),
 recipient_telegram_id text,
 price_nano bigint not null check(price_nano>0),
 reserve_nano bigint not null default 200000000 check(reserve_nano=200000000),
 fee_bps integer not null default 0 check(fee_bps between 0 and 500),
 state text not null default 'reserved' check(state in ('reserved','cancelled','expired','invalidated')),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '5 minutes',
 ended_at timestamptz,
 unique(buyer_telegram_id,request_id),
 check(buyer_telegram_id<>seller_telegram_id and buyer_wallet<>seller_wallet),
 check((state='reserved')=(ended_at is null))
);
create unique index v4_offchain_one_reservation on public.v4_offchain_orders(chat_id) where state='reserved';
create unique index v4_offchain_one_buyer_reservation on public.v4_offchain_orders(buyer_telegram_id) where state='reserved';
create index v4_offchain_order_seller on public.v4_offchain_orders(seller_telegram_id,created_at desc);
alter table public.v4_offchain_orders enable row level security;
revoke all on public.v4_offchain_orders from public,anon,authenticated;
grant select,insert,update on public.v4_offchain_orders to service_role;
-- Server projection excludes seller identity, wallet, and other private fields.
create function public.v4_offchain_catalog(p_chat text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select c.chat_id,c.username,c.title,c.price_nano::text as price_nano,c.checked_at,
 exists(select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state='reserved' and o.expires_at>now()) as reserved
 from public.v4_offchain_channels c
 where c.state='listed' and c.checked_at>now()-interval '3 minutes'
 and (p_chat is null or c.chat_id=p_chat)
 order by c.chat_id limit 50 offset greatest(0,least(coalesce(p_offset,0),10000)))x
$$;
create function public.v4_offchain_order_snapshot(p_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select id,chat_id,username,recipient_username,recipient_telegram_id is not null as recipient_verified,
 price_nano::text as price_nano,reserve_nano::text as reserve_nano,fee_bps,
 case when state='reserved' and expires_at<=now() then 'expired' else state end as state,
 created_at,expires_at,case when buyer_telegram_id=p_id then 'buyer' else 'seller' end as side
 from public.v4_offchain_orders where buyer_telegram_id=p_id or seller_telegram_id=p_id
 order by created_at desc,id limit 100)x
$$;
-- Preserve immutable commercial terms and invalidate unpaid reservations when seller changes them.
create function public.v4_offchain_invalidate_reservation()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.state<>'listed' or new.username is distinct from old.username or new.seller_telegram_id is distinct from old.seller_telegram_id or new.price_nano is distinct from old.price_nano or new.payout_wallet is distinct from old.payout_wallet then
  update public.v4_offchain_orders set state='invalidated',ended_at=clock_timestamp() where chat_id=old.chat_id and state='reserved';
 end if;
 return new;
end $$;
create trigger v4_offchain_invalidate_reservation after update on public.v4_offchain_channels
for each row execute function public.v4_offchain_invalidate_reservation();
create function public.v4_offchain_reserve(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text,p_revision uuid,p_price text,p_wallet text,p_recipient text,p_request uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare c public.v4_offchain_channels%rowtype; w text; u text; existing public.v4_offchain_orders%rowtype; result uuid;
begin
 if p_recipient is null or p_recipient !~ '^[a-z0-9_]{1,32}$' or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' or p_request is null then raise exception 'Invalid reservation';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41963));
 select lower(username) into u from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Telegram identity changed';end if;
 select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
 if w is null or w is distinct from p_wallet then raise exception 'Verified wallet required';end if;
 select * into existing from public.v4_offchain_orders where buyer_telegram_id=p_id and request_id=p_request;
 if found then
  if existing.chat_id<>p_chat or existing.buyer_wallet<>w or existing.recipient_username<>p_recipient or existing.price_nano::text<>p_price then raise exception 'Request mismatch';end if;
  return existing.id;
 end if;
 select * into c from public.v4_offchain_channels where chat_id=p_chat for update;
 if not found or c.state<>'listed' or c.revision is distinct from p_revision or c.checked_at<=clock_timestamp()-interval '3 minutes' or c.price_nano::text is distinct from p_price then raise exception 'Listing changed';end if;
 if c.seller_telegram_id=p_id or c.payout_wallet=w then raise exception 'Self purchase';end if;
 -- Channel lock serializes reservations and seller changes. The buyer index
 -- also prevents a single pilot identity from holding multiple listings.
 update public.v4_offchain_orders set state='expired',ended_at=clock_timestamp() where state='reserved' and expires_at<=clock_timestamp() and (chat_id=p_chat or buyer_telegram_id=p_id);
 if exists(select 1 from public.v4_offchain_orders where state='reserved' and (chat_id=p_chat or buyer_telegram_id=p_id)) then raise exception 'Already reserved';end if;
 insert into public.v4_offchain_orders(request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,recipient_telegram_id,price_nano)
 values(p_request,c.chat_id,c.username,c.seller_telegram_id,p_id,w,c.payout_wallet,p_recipient,case when u=p_recipient then p_id else null end,c.price_nano) returning id into result;
 return result;
end $$;
create function public.v4_offchain_cancel_reservation(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Telegram identity changed';end if;
 update public.v4_offchain_orders set state=case when expires_at<=clock_timestamp() then 'expired' else 'cancelled' end,ended_at=clock_timestamp() where id=p_order and buyer_telegram_id=p_id and state='reserved';
 return found;
end $$;
revoke all on function public.v4_offchain_catalog(text,integer),public.v4_offchain_order_snapshot(text),public.v4_offchain_invalidate_reservation(),public.v4_offchain_reserve(uuid,uuid,text,timestamptz,text,uuid,text,text,text,uuid),public.v4_offchain_cancel_reservation(uuid,uuid,text,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.v4_offchain_catalog(text,integer),public.v4_offchain_order_snapshot(text),public.v4_offchain_invalidate_reservation(),public.v4_offchain_reserve(uuid,uuid,text,timestamptz,text,uuid,text,text,text,uuid),public.v4_offchain_cancel_reservation(uuid,uuid,text,timestamptz,uuid) to service_role;
commit;
