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
commit;
