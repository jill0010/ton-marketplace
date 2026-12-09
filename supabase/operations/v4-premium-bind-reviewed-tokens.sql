-- Bind only the three accepted routes; never release checkout here.
begin;
lock table public.v4_premium_stablecoin_routes in share row exclusive mode;
do $$
begin
 if (select count(*) from public.v4_premium_stablecoin_routes)<>3 or exists(select 1 from public.v4_premium_stablecoin_routes where enabled or observer_ready) or exists(select 1 from public.v4_premium_stablecoin_invoices) then raise exception 'Unexpected live checkout state'; end if;
 if exists(select 1 from public.v4_premium_stablecoin_routes r join (values ('USDT','ETH','0xdac17f958d2ee523a2206206994597c13d831ec7'),
('USDT','TON','EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs'),
('USDT','TRX','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')) as v(currency,network,token) using(currency,network) where r.token_identifier is not null and r.token_identifier<>v.token) then raise exception 'Existing token binding mismatch'; end if;
 update public.v4_premium_stablecoin_routes r set token_identifier=v.token from (values ('USDT','ETH','0xdac17f958d2ee523a2206206994597c13d831ec7'),
('USDT','TON','EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs'),
('USDT','TRX','TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')) as v(currency,network,token) where r.currency=v.currency and r.network=v.network;
 if (select count(*) from public.v4_premium_stablecoin_routes where token_identifier is not null and not enabled and not observer_ready)<>3 then raise exception 'Incomplete disabled token binding'; end if;
end $$;
commit;
