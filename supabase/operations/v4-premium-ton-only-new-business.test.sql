-- CI only: real schema/trigger, no external connections or real transactions.
begin;
do $$
declare n text; old_invoice public.v4_premium_stablecoin_invoices%rowtype;
begin
  if (select count(*) from public.v4_premium_stablecoin_invoices where network in ('ETH','TRX'))<>2 then raise exception 'legacy history lost'; end if;
  for n in select unnest(array['ETH','TRX']) loop
    select * into old_invoice from public.v4_premium_stablecoin_invoices where network=n;
    begin
      insert into public.v4_premium_stablecoin_invoices(currency,network) values('USDT',n);
      raise exception 'new non-TON invoice accepted';
    exception when check_violation then
      if sqlerrm <> 'New Premium stablecoin invoices require USDT-TON' then raise; end if;
    end;
    begin
      update public.v4_premium_stablecoin_routes set enabled=true,observer_ready=true,token_identifier='ci-token' where network=n;
      raise exception 'non-TON route enabled';
    exception when check_violation then
      if sqlerrm not like '%v4_premium_ton_only_route_enabled%' then raise; end if;
    end;
    -- Historical metadata and proof-backed promotion keep their existing paths.
    update public.v4_premium_stablecoin_invoices set expires_at=expires_at,network=network where id=old_invoice.id;
    insert into public.premium_orders(id,user_id,buyer_wallet,recipient_username,plan_id,payment_address,payment_method,status,paid_at)
    values(old_invoice.id,old_invoice.user_id,old_invoice.buyer_wallet,old_invoice.recipient_username,old_invoice.plan_id,old_invoice.receiver,'USDT_'||n,'payment_detected',now());
    update public.premium_orders set status='processing' where id=old_invoice.id;
  end loop;
  for n in select unnest(array['USDT_TRC20','USDT_ETH','USDT_TRX']) loop
    begin
      insert into public.premium_orders(id,payment_method,status) values(gen_random_uuid(),n,'pending');
      raise exception 'new non-TON direct order accepted';
    exception when check_violation then
      if sqlerrm not like 'New Premium orders require TON%' then raise; end if;
    end;
  end loop;
  insert into public.v4_premium_stablecoin_invoices(user_id,buyer_wallet,request_id,recipient_username,plan_id,currency,network,receiver,token_identifier,base_usd,amount_micros)
  select '10000000-0000-0000-0000-000000000009','0:'||repeat('a',64),gen_random_uuid(),'testuser','quarter','USDT','TON',receiver,'ci-ton-token',30,30000000 from public.v4_premium_stablecoin_routes where network='TON';
  if not exists(select 1 from public.v4_premium_stablecoin_invoices where network='TON') then raise exception 'TON invoice unexpectedly blocked'; end if;
  insert into public.premium_orders(id,payment_method,status) values(gen_random_uuid(),'GRAM','pending');
  if exists(select 1 from public.v4_premium_stablecoin_routes where enabled) then raise exception 'release state changed'; end if;
end $$;
rollback;
