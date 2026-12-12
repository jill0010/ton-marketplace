begin;
-- Independent auction operations schema; no production installation or
-- wallet payment authorization. Drafts are not NFT custody or ownership.
create table public.v4_nft_auction_drafts (
 id uuid primary key default gen_random_uuid(),
 seller_wallet text not null check(seller_wallet ~ '^0:[0-9a-f]{64}$'),
 nft_address text not null check(nft_address ~ '^0:[0-9a-f]{64}$'),
 collection_address text not null check(collection_address ~ '^0:[0-9a-f]{64}$'),
 item_index text not null check(item_index ~ '^(0|[1-9][0-9]{0,77})$'),
 asset_type text not null check(asset_type in ('username','phone_number','gift')),
 title text not null check(length(title) between 1 and 255),
 opening_nano text not null check(opening_nano ~ '^[1-9][0-9]{0,18}$' and opening_nano::numeric<=1000000000000000000),
 buy_now_nano text check(buy_now_nano ~ '^[1-9][0-9]{0,18}$' and buy_now_nano::numeric>opening_nano::numeric and buy_now_nano::numeric<=1000000000000000000),
 updated_at timestamptz not null default now(),
 unique(seller_wallet,nft_address)
);
-- Only a trusted chain projection writer may populate verified listings/bids.
-- There is intentionally no browser-write policy or publication RPC.
create table public.v4_nft_auctions (
 id uuid primary key default gen_random_uuid(),
 network_global_id integer not null check(network_global_id in (-3,-239)),
 auction_address text not null check(auction_address ~ '^0:[0-9a-f]{64}$'),
 auction_id text not null check(auction_id ~ '^[1-9][0-9]{0,18}$'),
 nft_address text not null check(nft_address ~ '^0:[0-9a-f]{64}$'),
 seller_wallet text not null check(seller_wallet ~ '^0:[0-9a-f]{64}$'),
 asset_type text not null check(asset_type in ('username','phone_number','gift')),
 title text not null check(length(title) between 1 and 255),
 opening_nano text not null check(opening_nano ~ '^[1-9][0-9]{0,18}$' and opening_nano::numeric<=1000000000000000000),
 buy_now_nano text check(buy_now_nano ~ '^[1-9][0-9]{0,18}$' and buy_now_nano::numeric>opening_nano::numeric and buy_now_nano::numeric<=1000000000000000000),
 highest_nano text check(highest_nano ~ '^[1-9][0-9]{0,18}$' and highest_nano::numeric>=opening_nano::numeric and highest_nano::numeric<=1000000000000000000),
 minimum_step_nano text not null check(minimum_step_nano ~ '^[1-9][0-9]{0,18}$' and minimum_step_nano::numeric<=1000000000000000000),
 step_bps integer not null default 500 check(step_bps between 1 and 10000),
 fee_bps integer not null default 0 check(fee_bps between 0 and 500),
 state text not null check(state in ('waiting_bid','active','ended','delivering','settlement_pending','settled','cancelled','quarantined')),
 started_at bigint check(started_at between 1 and 4102444800),
 ends_at bigint check(ends_at between 1 and 4102444800),
 observed_at bigint not null check(observed_at between 1 and 4102444800),
 evidence_hash text not null check(evidence_hash ~ '^[0-9a-f]{64}$' and evidence_hash<>repeat('0',64)),
 public_visible boolean not null default false,
 unique(network_global_id,auction_address),
 unique(network_global_id,auction_address,auction_id),
 check(state<>'waiting_bid' or (started_at is null and ends_at is null and highest_nano is null)),
 check(state<>'active' or (started_at is not null and ends_at>started_at and highest_nano is not null))
);
create unique index v4_nft_auction_live_nft_idx on public.v4_nft_auctions(network_global_id,nft_address) where state not in ('settled','cancelled');
create index v4_nft_auction_public_idx on public.v4_nft_auctions(public_visible,network_global_id,observed_at desc);
create table public.v4_nft_auction_bids (
 auction_ref uuid not null references public.v4_nft_auctions(id),
 bid_id text not null check(bid_id ~ '^[1-9][0-9]{0,19}$' and bid_id::numeric<=18446744073709551615),
 payer_wallet text not null check(payer_wallet ~ '^0:[0-9a-f]{64}$'),
 principal_nano text not null check(principal_nano ~ '^[1-9][0-9]{0,18}$' and principal_nano::numeric<=1000000000000000000),
 reserve_nano text not null default '200000000' check(reserve_nano='200000000'),
 state text not null check(state in ('leading','outbid','refund_pending','refund_dispatched','refunded','won','settlement_pending','settled','quarantined')),
 accepted_at bigint not null check(accepted_at between 1 and 4102444800),
 evidence_hash text not null check(evidence_hash ~ '^[0-9a-f]{64}$' and evidence_hash<>repeat('0',64)),
 receipt_hash text check(receipt_hash ~ '^[0-9a-f]{64}$' and receipt_hash<>repeat('0',64)),
 primary key(auction_ref,bid_id),
 check(state not in ('refunded','settled') or receipt_hash is not null)
);
create index v4_nft_auction_bids_wallet_idx on public.v4_nft_auction_bids(payer_wallet,accepted_at desc);
alter table public.v4_nft_auction_drafts enable row level security;
alter table public.v4_nft_auctions enable row level security;
alter table public.v4_nft_auction_bids enable row level security;
revoke all on public.v4_nft_auction_drafts, public.v4_nft_auctions, public.v4_nft_auction_bids from public, anon, authenticated;
grant select,insert,update on public.v4_nft_auction_drafts, public.v4_nft_auctions, public.v4_nft_auction_bids to service_role;

-- Business controls are separate from immutable chain terms and custody.
alter table public.v4_nft_auctions add column operations_hold boolean not null default false;
alter table public.v4_nft_auctions add column operations_revision integer not null default 0;
alter table public.v4_nft_auctions add column rank_nano numeric generated always as (coalesce(highest_nano,opening_nano)::numeric) stored;
create index v4_auction_rank_idx on public.v4_nft_auctions(network_global_id,rank_nano desc,id) where public_visible and not operations_hold and state in ('active','waiting_bid');
create table public.v4_auction_business_settings(
 id integer primary key check(id=1),revision integer not null default 0,
 fee_bps integer not null default 0 check(fee_bps between 0 and 500),
 step_bps integer not null default 500 check(step_bps between 1 and 10000),
 minimum_step_nano text not null default '10000000' check(minimum_step_nano ~ '^[1-9][0-9]{0,18}$'
 and minimum_step_nano::numeric<=1000000000000000000),
 duration_seconds integer not null default 604800 check(duration_seconds between 3600 and 2592000),
 extension_seconds integer not null default 3600 check(extension_seconds between 60 and 86400),
 drafts_enabled boolean not null default true,check(extension_seconds<=duration_seconds)
);
insert into public.v4_auction_business_settings(id) values(1);
create table public.v4_auction_business_audit(revision integer primary key,actor uuid not null,reason text not null,settings jsonb not null,created_at timestamptz not null default now());
create table public.v4_auction_operations_audit(auction_ref uuid not null references public.v4_nft_auctions(id),revision integer not null,actor uuid not null,action text not null check(action in ('hold','restore','review')),reason text not null check(length(trim(reason)) between 5 and 500),created_at timestamptz not null default now(),primary key(auction_ref,revision));
alter table public.v4_auction_business_settings enable row level security;
alter table public.v4_auction_business_audit enable row level security;
alter table public.v4_auction_operations_audit enable row level security;
revoke all on public.v4_auction_business_settings,public.v4_auction_business_audit,public.v4_auction_operations_audit from public,anon,authenticated;
grant select,insert,update on public.v4_auction_business_settings to service_role;
grant select,insert on public.v4_auction_business_audit,public.v4_auction_operations_audit to service_role;
create function public.v4_auction_save_business(p_actor uuid,p_revision integer,p_reason text,p_settings jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare r public.v4_auction_business_settings;
begin
 if p_actor is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 or jsonb_typeof(p_settings) is distinct from 'object' then raise exception 'invalid settings';end if;
 if jsonb_typeof(p_settings->'drafts_enabled') is distinct from 'boolean' or jsonb_typeof(p_settings->'minimum_step_nano') is distinct from 'string' or exists(select 1 from unnest(array['fee_bps','step_bps','duration_seconds','extension_seconds']) k where jsonb_typeof(p_settings->k) is distinct from 'number' or (p_settings->>k) !~ '^[0-9]+$'
) then raise exception 'invalid parameter types';end if;
 update public.v4_auction_business_settings set fee_bps=(p_settings->>'fee_bps')::integer,step_bps=(p_settings->>'step_bps')::integer,minimum_step_nano=p_settings->>'minimum_step_nano',duration_seconds=(p_settings->>'duration_seconds')::integer,extension_seconds=(p_settings->>'extension_seconds')::integer,drafts_enabled=(p_settings->>'drafts_enabled')::boolean,revision=revision+1 where id=1 and revision=p_revision returning * into r;
 if not found then raise exception 'revision conflict';end if;
 insert into public.v4_auction_business_audit(revision,actor,reason,settings) values(r.revision,p_actor,trim(p_reason),to_jsonb(r));return r.revision;
end $$;
create function public.v4_auction_record_operation(p_actor uuid,p_id uuid,p_revision integer,p_action text,p_reason text)
returns integer language plpgsql security invoker set search_path='' as $$
declare r public.v4_nft_auctions;
begin
 if p_actor is null or p_action is null or p_action not in ('hold','restore','review') or p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'invalid operation';end if;
 update public.v4_nft_auctions set operations_hold=case when p_action='hold' then true when p_action='restore' then false else operations_hold end,operations_revision=operations_revision+1
 where id=p_id and operations_revision=p_revision and (p_action<>'restore' or (operations_hold and state not in ('quarantined','cancelled'))) returning * into r;
 if not found then raise exception 'revision conflict or unsafe restore';end if;
 insert into public.v4_auction_operations_audit(auction_ref,revision,actor,action,reason) values(r.id,r.operations_revision,p_actor,p_action,trim(p_reason));return r.operations_revision;
end $$;
revoke all on function public.v4_auction_save_business(uuid,integer,text,jsonb),public.v4_auction_record_operation(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.v4_auction_save_business(uuid,integer,text,jsonb),public.v4_auction_record_operation(uuid,uuid,integer,text,text) to service_role;

create table public.v4_auction_ownership_history(
 auction_ref uuid not null references public.v4_nft_auctions(id),
 transaction_hash text not null check(transaction_hash ~ '^[a-f0-9]{64}$' and transaction_hash<>repeat('0',64)),
 evidence_hash text not null check(evidence_hash ~ '^[a-f0-9]{64}$' and evidence_hash<>repeat('0',64)),
 kind text not null check(kind in ('custody','delivery','return')),
 occurred_at bigint not null check(occurred_at between 1 and 4102444800),
 primary key(auction_ref,transaction_hash)
);
create table public.v4_auction_subscriptions(
 auction_ref uuid not null references public.v4_nft_auctions(id),
 wallet text not null check(wallet ~ '^0:[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),
 primary key(wallet,auction_ref)
);
alter table public.v4_auction_ownership_history enable row level security;
alter table public.v4_auction_subscriptions enable row level security;
revoke all on public.v4_auction_ownership_history,public.v4_auction_subscriptions from public,anon,authenticated;
grant select,insert on public.v4_auction_ownership_history to service_role;
grant select,insert,delete on public.v4_auction_subscriptions to service_role;
create function public.v4_auction_set_subscription(p_wallet text,p_id uuid,p_enabled boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_wallet is null or p_wallet !~ '^0:[a-f0-9]{64}$' or p_id is null or p_enabled is null then raise exception 'invalid subscription';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_wallet,0));
 if not p_enabled then
 delete from public.v4_auction_subscriptions where wallet=p_wallet and auction_ref=p_id;return false;
 end if;
 if not exists(select 1 from public.v4_nft_auctions where id=p_id and network_global_id=-239 and public_visible and not operations_hold and state in ('waiting_bid','active')) then raise exception 'auction unavailable';end if;
 if not exists(select 1 from public.v4_auction_subscriptions where wallet=p_wallet and auction_ref=p_id) and (select count(*) from public.v4_auction_subscriptions where wallet=p_wallet)>=100 then raise exception 'subscription limit';end if;
 insert into public.v4_auction_subscriptions(wallet,auction_ref) values(p_wallet,p_id) on conflict do nothing;return true;
end $$;
revoke all on function public.v4_auction_set_subscription(text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.v4_auction_set_subscription(text,uuid,boolean) to service_role;
commit;
