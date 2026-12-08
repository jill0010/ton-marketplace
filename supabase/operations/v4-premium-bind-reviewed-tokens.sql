-- Only bind reviewed token identifiers. Never release checkout or mark observer ready here.
begin;
lock table public.v4_premium_stablecoin_routes in share row exclusive mode;
do $$
begin
 if (select count(*) from public.v4_premium_stablecoin_routes)<>8
 or exists(select 1 from public.v4_premium_stablecoin_routes where enabled or observer_ready)
 or exists(select 1 from public.v4_premium_stablecoin_invoices) then raise exception 'Unexpected live checkout state'; end if;
 if exists(select 1 from public.v4_premium_stablecoin_routes r join (values ('USDT','ETH','0xdac17f958d2ee523a2206206994597c13d831ec7'),
('USDT','POL','0xc2132d05d31c914a87c6611c10748aeb04b58e8f'),
('USDT','BSC','0x55d398326f99059ff775485246999027b3197955'),
('USDT','TON','EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs'),
('USDT','TRX','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'),
('USDC','ETH','0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'),
('USDC','POL','0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'),
('USDC','Base','0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')) as v(currency,network,token) using(currency,network) where r.token_identifier is not null and r.token_identifier<>v.token) then raise exception 'Existing token binding mismatch'; end if;
 update public.v4_premium_stablecoin_routes r set token_identifier=v.token from (values ('USDT','ETH','0xdac17f958d2ee523a2206206994597c13d831ec7'),
('USDT','POL','0xc2132d05d31c914a87c6611c10748aeb04b58e8f'),
('USDT','BSC','0x55d398326f99059ff775485246999027b3197955'),
('USDT','TON','EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs'),
('USDT','TRX','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'),
('USDC','ETH','0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'),
('USDC','POL','0x3c499c542cef5e3811e1192ce70d8cc03d5c3359'),
('USDC','Base','0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')) as v(currency,network,token) where r.currency=v.currency and r.network=v.network;
 if (select count(*) from public.v4_premium_stablecoin_routes where token_identifier is not null and not enabled and not observer_ready)<>8 then raise exception 'Incomplete disabled token binding'; end if;
end $$;
commit;
