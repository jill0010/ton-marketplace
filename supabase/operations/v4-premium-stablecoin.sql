-- Staged V4 Premium stablecoin invoices. Apply only after schema review.
begin;
create table if not exists public.v4_premium_stablecoin_routes (
 currency text not null,
 network text not null,
 receiver text not null,
 token_identifier text,
 enabled boolean not null default false,
 observer_ready boolean not null default false,
 primary key(currency,network),
 check (not enabled or (observer_ready and token_identifier is not null)),
 check ((currency='USDT' and network in ('ETH','TON','POL','BSC','TRX')) or
        (currency='USDC' and network in ('ETH','Base','POL')))
);
insert into public.v4_premium_stablecoin_routes(currency,network,receiver)
values ('USDT','ETH','0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71'),
('USDT','TON','UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC'),
('USDT','POL','0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71'),
('USDT','BSC','0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71'),
('USDT','TRX','TV2HKYeZLb96nBETx9szAm7xuK8cK3wTwh'),
('USDC','ETH','0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71'),
('USDC','Base','0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71'),
('USDC','POL','0xB3fb1E896E937a1EfD9D491b3ea967d53eF4cf71')
on conflict(currency,network) do nothing;
create table if not exists public.v4_premium_stablecoin_invoices (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id),
 buyer_wallet text not null check (buyer_wallet ~ '^0:[0-9a-f]{64}$'),
 request_id uuid not null,
 recipient_username text not null check (recipient_username ~ '^[A-Za-z][A-Za-z0-9_]{3,31}$'),
 plan_id text not null check (plan_id in ('quarter','half-year','year')),
 currency text not null,
 network text not null,
 receiver text not null,
 token_identifier text not null,
 base_usd numeric(12,2) not null check(base_usd>0),
 amount_micros bigint not null check(amount_micros>0),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '30 minutes'),
 unique(user_id,request_id),
 unique(currency,network,receiver,token_identifier,amount_micros),
 foreign key(currency,network) references public.v4_premium_stablecoin_routes(currency,network)
);
-- Permanent unique amounts within each route avoid reassigning late transfers.
-- The observer must additionally verify actual sender/proof, token, destination,
-- amount, finality, transaction identity and timing; amount alone is insufficient.
create table if not exists public.v4_premium_stablecoin_receipts (
 invoice_id uuid primary key references public.v4_premium_stablecoin_invoices(id),
 network text not null,
 event_id text not null,
 evidence jsonb not null,
 verified_at timestamptz not null default now(),
 unique(network,event_id)
);
alter table public.v4_premium_stablecoin_routes enable row level security;
alter table public.v4_premium_stablecoin_invoices enable row level security;
alter table public.v4_premium_stablecoin_receipts enable row level security;
revoke all on public.v4_premium_stablecoin_routes,public.v4_premium_stablecoin_invoices,public.v4_premium_stablecoin_receipts from public,anon,authenticated;
grant select,insert,update on public.v4_premium_stablecoin_routes,public.v4_premium_stablecoin_invoices,public.v4_premium_stablecoin_receipts to service_role;
commit;
