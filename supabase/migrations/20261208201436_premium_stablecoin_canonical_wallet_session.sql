CREATE OR REPLACE FUNCTION public.v4_create_premium_invoice_core(p_user_id uuid, p_request_id uuid, p_buyer_wallet text, p_plan_id text, p_recipient text, p_currency text, p_network text, p_receiver text, p_acceptance boolean, p_token_identifier text)
 RETURNS TABLE(id uuid, currency text, network text, receiver text, amount_text text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 r public.v4_premium_stablecoin_routes%rowtype;
 i public.v4_premium_stablecoin_invoices%rowtype;
 permit public.v4_premium_acceptance_permit%rowtype;
 price numeric;
 base bigint;
 candidate bigint;
begin
 if p_plan_id not in ('quarter','half-year','year') or p_recipient !~ '^[A-Za-z][A-Za-z0-9_]{3,31}$' then raise exception 'invalid request'; end if;
 if not exists(select 1 from public.get_current_ton_wallet_identity(p_user_id) w where lower(w.wallet_address)=p_buyer_wallet and w.network='-239' and w.verified_at<=now()+interval '30 seconds' and w.proof_expires_at>now()) then raise exception 'wallet verification required'; end if;
 select * into r from public.v4_premium_stablecoin_routes x where x.currency=p_currency and x.network=p_network for update;
 if not found or r.receiver<>p_receiver or r.token_identifier is distinct from p_token_identifier or nullif(r.token_identifier,'') is null or p_acceptance is null then raise exception 'route unavailable'; end if;
 if p_acceptance then
  if r.enabled or r.observer_ready or exists(select 1 from public.v4_premium_stablecoin_routes where enabled or observer_ready) then raise exception 'public routes must stay closed';end if;
  select * into permit from public.v4_premium_acceptance_permit where singleton for update;
  if not found or permit.authorized_until<=now() or permit.authorized_until>now()+interval '1 hour' or permit.buyer_wallet<>p_buyer_wallet or permit.plan_id<>p_plan_id or permit.recipient_username<>p_recipient or permit.currency<>p_currency or permit.network<>p_network then raise exception 'no matching controlled acceptance permit';end if;
 else
  if not r.enabled or not r.observer_ready then raise exception 'route unavailable';end if;
 end if;
 select * into i from public.v4_premium_stablecoin_invoices x where x.user_id=p_user_id and x.request_id=p_request_id;
 if p_acceptance and permit.invoice_id is not null and (i.id is null or i.id<>permit.invoice_id) then raise exception 'acceptance permit already consumed';end if;
 if p_acceptance and permit.invoice_id is null and i.id is not null then raise exception 'existing invoice cannot consume permit';end if;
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
 if p_acceptance and permit.invoice_id is null then
  update public.v4_premium_acceptance_permit set invoice_id=i.id,consumed_at=now() where singleton and invoice_id is null;
  if not found then raise exception 'acceptance permit consumed';end if;
 end if;
 return query select i.id,i.currency,i.network,i.receiver,to_char(i.amount_micros::numeric/1000000,'FM999999999999990.000000'),i.expires_at;
end $function$;
REVOKE EXECUTE ON FUNCTION public.v4_create_premium_invoice_core(uuid,uuid,text,text,text,text,text,text,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.v4_create_premium_invoice_core(uuid,uuid,text,text,text,text,text,text,boolean,text) TO service_role;
