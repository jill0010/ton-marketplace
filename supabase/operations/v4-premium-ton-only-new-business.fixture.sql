-- CI only: existing historical invoices before the TON-only increment.
insert into auth.users values('10000000-0000-0000-0000-000000000009');
insert into public.v4_premium_stablecoin_invoices(id,user_id,buyer_wallet,request_id,recipient_username,plan_id,currency,network,receiver,token_identifier,base_usd,amount_micros)
select case network when 'ETH' then '20000000-0000-0000-0000-000000000009'::uuid else '20000000-0000-0000-0000-000000000010'::uuid end,
 '10000000-0000-0000-0000-000000000009','0:'||repeat('a',64),gen_random_uuid(),'testuser','quarter','USDT',network,receiver,'ci-old-token',30,30000000
from public.v4_premium_stablecoin_routes where network in ('ETH','TRX');
