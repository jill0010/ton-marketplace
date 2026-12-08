begin;
-- Service-only allocation, serialized per route; existing request IDs are replay-safe.
create or replace function public.v4_create_premium_stablecoin_invoice(
 p_user_id uuid,p_request_id uuid,p_buyer_wallet text,p_plan_id text,p_recipient text,
 p_currency text,p_network text,p_receiver text)
returns table(id uuid,currency text,network text,receiver text,amount_text text,expires_at timestamptz)
language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 r public.v4_premium_stablecoin_routes%rowtype;
 i public.v4_premium_stablecoin_invoices%rowtype;
 price numeric;
 base bigint;
 candidate bigint;
begin
 if p_plan_id not in ('quarter','half-year','year') or p_recipient !~ '^[A-Za-z][A-Za-z0-9_]{3,31}$' then raise exception 'invalid request'; end if;
 if not exists(select 1 from public.ton_verified_wallets w where w.user_id=p_user_id and lower(w.wallet_address)=p_buyer_wallet and w.network='-239' and w.verified_at between now()-interval '10 minutes' and now()+interval '30 seconds') then raise exception 'wallet verification required'; end if;
 select * into r from public.v4_premium_stablecoin_routes x where x.currency=p_currency and x.network=p_network for update;
 if not found or not r.enabled or not r.observer_ready or r.receiver<>p_receiver or nullif(r.token_identifier,'') is null then raise exception 'route unavailable'; end if;
 select * into i from public.v4_premium_stablecoin_invoices x where x.user_id=p_user_id and x.request_id=p_request_id;
 if found then
  if i.buyer_wallet<>p_buyer_wallet or i.plan_id<>p_plan_id or i.recipient_username<>p_recipient or i.currency<>p_currency or i.network<>p_network or i.receiver<>r.receiver or i.token_identifier<>r.token_identifier or i.expires_at<=now() then raise exception 'request conflict or expired'; end if;
 else
  select market_usd into price from public.premium_pricing where premium_pricing.id=p_plan_id;
  if price is null or price<=0 or price<>round(price,2) then raise exception 'invalid pricing'; end if;
  base:=(price*1000000)::bigint;
  -- Unique increment of up to 0.009999 stablecoin, never reuse expired amounts.
  select n into candidate from generate_series(base,base+9999) n where not exists(
   select 1 from public.v4_premium_stablecoin_invoices x where x.currency=p_currency and x.network=p_network and x.receiver=r.receiver and x.token_identifier=r.token_identifier and x.amount_micros=n
  ) order by n limit 1;
  if candidate is null then raise exception 'invoice amount capacity exhausted'; end if;
  insert into public.v4_premium_stablecoin_invoices(user_id,request_id,buyer_wallet,recipient_username,plan_id,currency,network,receiver,token_identifier,base_usd,amount_micros)
  values(p_user_id,p_request_id,p_buyer_wallet,p_recipient,p_plan_id,p_currency,p_network,r.receiver,r.token_identifier,price,candidate)
  returning * into i;
 end if;
 return query select i.id,i.currency,i.network,i.receiver,to_char(i.amount_micros::numeric/1000000,'FM999999999999990.000000'),i.expires_at;
end $$;
revoke all on function public.v4_create_premium_stablecoin_invoice(uuid,uuid,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.v4_create_premium_stablecoin_invoice(uuid,uuid,text,text,text,text,text,text) to service_role;
commit;
