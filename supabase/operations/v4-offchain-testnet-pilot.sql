begin;
-- Single operator-enrolled private Testnet channel pilot. No payment admission,
-- wallet proof inference, contract deployment or public payment endpoint.
alter table public.v4_offchain_orders drop constraint v4_offchain_orders_state_check;
alter table public.v4_offchain_orders add constraint v4_offchain_orders_state_check
 check(state in ('reserved','cancelled','expired','invalidated','pilot_locked'));
create table public.v4_offchain_testnet_pilot(
 chat_id text primary key references public.v4_offchain_channels(chat_id),
 seller_id text not null check(seller_id ~ '^[1-9][0-9]{0,19}$'),
 buyer_id text not null check(buyer_id ~ '^[1-9][0-9]{0,19}$'),
 recipient_id text not null check(recipient_id ~ '^[1-9][0-9]{0,19}$'),
 recipient_username text not null check(recipient_username ~ '^[a-z0-9_]{1,32}$'),
 seller_wallet text not null check(seller_wallet ~ '^0:[0-9a-f]{64}$'),
 buyer_wallet text not null check(buyer_wallet ~ '^0:[0-9a-f]{64}$'),
 price_nano bigint not null check(price_nano between 1 and 1000000000),
 network_global_id integer not null default -3 check(network_global_id=-3),
 -- Enrollment is a manual operator attestation, NOT a TON Proof assertion.
 enrolled_at timestamptz not null default clock_timestamp(),
 order_id uuid unique references public.v4_offchain_orders(id),
 check(seller_id<>buyer_id and seller_id<>recipient_id and seller_wallet<>buyer_wallet)
);
alter table public.v4_offchain_testnet_pilot enable row level security;
revoke all on public.v4_offchain_testnet_pilot from public,anon,authenticated,service_role;
grant select,update(order_id) on public.v4_offchain_testnet_pilot to service_role;
-- Protect the enrolled channel from public listing even before pilot order
-- creation; the public catalog never advertises a private testnet pilot.
create function public.v4_offchain_guard_testnet_listing()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.v4_offchain_testnet_pilot p where p.chat_id=new.chat_id) then
  if new.state='listed' then raise exception 'Channel enrolled in private Testnet pilot';end if;
  if new.seller_telegram_id is distinct from old.seller_telegram_id or new.username is distinct from old.username then
   raise exception 'Pilot channel identity locked';
  end if;
 end if;
 return new;
end $$;
create trigger v4_offchain_guard_testnet_listing before update on public.v4_offchain_channels
for each row execute function public.v4_offchain_guard_testnet_listing();
create function public.v4_offchain_validate_testnet_enrollment()
returns trigger language plpgsql security invoker set search_path='' as $$
declare c public.v4_offchain_channels%rowtype;
begin
 select * into c from public.v4_offchain_channels where chat_id=new.chat_id for update;
 if not found or c.state not in ('draft','delisted') or c.seller_telegram_id<>new.seller_id or new.order_id is not null then
  raise exception 'Enroll only a saved, nonpublic channel belonging to seller';
 end if;
 if exists(select 1 from public.v4_offchain_orders o where o.chat_id=new.chat_id and o.state in ('reserved','pilot_locked')) or exists(select 1 from public.v4_offchain_delivery d where d.chat_id=new.chat_id) then
  raise exception 'Channel already reserved or funded';
 end if;
 return new;
end $$;
create trigger v4_offchain_validate_testnet_enrollment before insert on public.v4_offchain_testnet_pilot
for each row execute function public.v4_offchain_validate_testnet_enrollment();
create function public.v4_offchain_testnet_offer(p_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (
 select p.chat_id,c.username,c.title,p.recipient_username,p.price_nano::text as price_nano
 from public.v4_offchain_testnet_pilot p join public.v4_offchain_channels c using(chat_id)
 where p.buyer_id=p_id and p.order_id is null and c.state in ('draft','delisted') and c.seller_telegram_id=p.seller_id
 order by p.chat_id limit 10)x
$$;
create function public.v4_offchain_lock_testnet_pilot(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text,p_revision uuid,p_recipient text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare c public.v4_offchain_channels%rowtype; p public.v4_offchain_testnet_pilot%rowtype; result uuid; t timestamptz:=clock_timestamp();
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41965));
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Buyer identity changed';end if;
 select * into c from public.v4_offchain_channels where chat_id=p_chat for update;
 if not found or c.state not in ('draft','delisted') or c.revision is distinct from p_revision then raise exception 'Channel changed';end if;
 select * into p from public.v4_offchain_testnet_pilot where chat_id=p_chat and buyer_id=p_id for update;
 if not found or p.seller_id<>c.seller_telegram_id or p.recipient_username is distinct from p_recipient then raise exception 'No approved pilot';end if;
 if p.order_id is not null then return p.order_id;end if;
 if exists(select 1 from public.v4_offchain_orders o where (o.chat_id=p_chat or o.buyer_telegram_id=p_id) and o.state in ('reserved','pilot_locked')) or exists(select 1 from public.v4_offchain_delivery d where d.chat_id=p_chat) then raise exception 'Existing order';end if;
 -- Recipient must have independently logged in with the enrolled numeric ID
 -- and exact current username; no arbitrary username resolution.
 perform 1 from public.v4_telegram_identities i where i.telegram_id=p.recipient_id and lower(i.username)=p.recipient_username and i.expires_at>clock_timestamp() limit 1 for update;
 if not found then raise exception 'Recipient must log in first';end if;
 -- Reservation ends here. No expiry or unpaid-cancel path can release the
 -- durable pilot lock. Payment adapter and reconciliation remain disabled.
 insert into public.v4_offchain_orders(request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,recipient_telegram_id,price_nano,state,created_at,expires_at,ended_at)
 values(gen_random_uuid(),p_chat,c.username,p.seller_id,p.buyer_id,p.buyer_wallet,p.seller_wallet,p.recipient_username,p.recipient_id,p.price_nano,'pilot_locked',t,t,t) returning id into result;
 update public.v4_offchain_testnet_pilot set order_id=result where chat_id=p_chat and order_id is null;
 if not found then raise exception 'Pilot already claimed';end if;
 return result;
end $$;
revoke all on function public.v4_offchain_guard_testnet_listing(),public.v4_offchain_validate_testnet_enrollment(),public.v4_offchain_testnet_offer(text),public.v4_offchain_lock_testnet_pilot(uuid,uuid,text,timestamptz,text,uuid,text) from public,anon,authenticated;
grant execute on function public.v4_offchain_guard_testnet_listing(),public.v4_offchain_testnet_offer(text),public.v4_offchain_lock_testnet_pilot(uuid,uuid,text,timestamptz,text,uuid,text) to service_role;
commit;
