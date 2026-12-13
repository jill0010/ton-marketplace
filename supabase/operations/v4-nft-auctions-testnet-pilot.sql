begin;
-- Isolated Testnet synthetic NFTs must never become public catalog listings.
create table public.v4_nft_auction_testnet_pilots(
 auction_address text primary key check(auction_address ~ '^0:[0-9a-f]{64}$'),
 network_global_id integer not null check(network_global_id=-3),
 nft_address text not null check(nft_address ~ '^0:[0-9a-f]{64}$'),
 auction_id text not null check(auction_id ~ '^[1-9][0-9]{0,18}$'),
 observed_at bigint not null check(observed_at>0),
 anchor text not null check(anchor ~ '^[0-9a-f]{64}$'),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and snapshot->>'public_visible'='false'),
 updated_at timestamptz not null default now()
);
alter table public.v4_nft_auction_testnet_pilots enable row level security;
revoke all on public.v4_nft_auction_testnet_pilots from public,anon,authenticated;
grant select,insert,update on public.v4_nft_auction_testnet_pilots to service_role;
create function public.v4_auction_sync_testnet_pilot(p_row jsonb) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_row->>'network_global_id' is distinct from '-3' or p_row->>'public_visible' is distinct from 'false' or jsonb_typeof(p_row->'bids') is distinct from 'array' then raise exception 'invalid private pilot';end if;
 if jsonb_array_length(p_row->'bids')>20 or (p_row->>'observed_at')::bigint not between extract(epoch from clock_timestamp())-120 and extract(epoch from clock_timestamp()) then raise exception 'stale or excessive pilot';end if;
 insert into public.v4_nft_auction_testnet_pilots(auction_address,network_global_id,nft_address,auction_id,observed_at,anchor,snapshot)
 values(p_row->>'auction_address',-3,p_row->>'nft_address',p_row->>'auction_id',(p_row->>'observed_at')::bigint,p_row->>'anchor',p_row)
 on conflict(auction_address) do update set observed_at=excluded.observed_at,anchor=excluded.anchor,snapshot=excluded.snapshot,updated_at=clock_timestamp()
 where v4_nft_auction_testnet_pilots.nft_address=excluded.nft_address and v4_nft_auction_testnet_pilots.auction_id=excluded.auction_id and v4_nft_auction_testnet_pilots.observed_at<excluded.observed_at;
 return found;
end $$;
revoke all on function public.v4_auction_sync_testnet_pilot(jsonb) from public,anon,authenticated;
grant execute on function public.v4_auction_sync_testnet_pilot(jsonb) to service_role;
commit;
