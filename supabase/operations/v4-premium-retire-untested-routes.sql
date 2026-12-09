begin;
-- Remove unused disabled routes only. FK and validated constraint abort if any historical invoice or permit prevents removal.
lock table public.v4_premium_stablecoin_routes in share row exclusive mode;
delete from public.v4_premium_stablecoin_routes
where not (currency='USDT' and network in ('TON','TRX','ETH'))
and not enabled and not observer_ready;
alter table public.v4_premium_stablecoin_routes drop constraint if exists v4_premium_accepted_routes_only;
alter table public.v4_premium_stablecoin_routes add constraint v4_premium_accepted_routes_only
check (currency='USDT' and network in ('TON','TRX','ETH'));
commit;
