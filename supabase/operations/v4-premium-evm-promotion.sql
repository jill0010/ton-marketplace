begin;
alter table public.premium_orders drop constraint if exists premium_orders_payment_method_check;
alter table public.premium_orders add constraint premium_orders_payment_method_check check(payment_method in ('GRAM','USDT_TRC20','USDT_ETH','USDT_TON','USDT_POL','USDT_BSC','USDT_TRX','USDC_ETH','USDC_Base','USDC_POL'));
create or replace function public.v4_promote_premium_evm_payment(p_invoice_id uuid,p_event_id text,p_evidence jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare i public.v4_premium_stablecoin_invoices%rowtype; existing public.v4_premium_stablecoin_receipts%rowtype; paid_time timestamptz; event_key text;
begin
 select * into i from public.v4_premium_stablecoin_invoices where id=p_invoice_id for update;
 if not found or i.network not in ('ETH','POL','BSC','Base') then raise exception 'invalid invoice'; end if;
 if p_event_id !~ '^0x[0-9a-f]{64}:[0-9]+$' or p_evidence->>'eventId' is distinct from p_event_id or p_evidence->>'network' is distinct from i.network or p_evidence->>'amountMicros' is distinct from i.amount_micros::text or p_evidence->>'token' is distinct from lower(i.token_identifier) or p_evidence->>'receiver' is distinct from lower(i.receiver) or coalesce(p_evidence->>'sender','') !~ '^0x[0-9a-f]{40}$' then raise exception 'invalid evidence binding'; end if;
 paid_time:=(p_evidence->>'chainTimestamp')::timestamptz;
 if paid_time is null or paid_time<i.created_at or paid_time>i.expires_at then raise exception 'outside payment window'; end if;
 select * into existing from public.v4_premium_stablecoin_receipts where invoice_id=i.id;
 if found then
  if existing.event_id<>p_event_id or existing.evidence<>p_evidence then raise exception 'different payment already accepted'; end if;
  return i.id;
 end if;
 event_key:=i.network||':'||p_event_id;
 insert into public.premium_orders(id,order_no,user_id,buyer_wallet,recipient_username,plan_id,plan_name,market_usd,usd_amount,gram_usd_rate,gram_amount,payment_address,payment_method,status,created_at,expires_at,paid_at)
 values(i.id,'SC-'||i.id::text,i.user_id,i.buyer_wallet,i.recipient_username,i.plan_id,case i.plan_id when 'quarter' then '3 months' when 'half-year' then '6 months' else '12 months' end,i.base_usd,i.base_usd,1,i.amount_micros::numeric/1000000,i.receiver,i.currency||'_'||i.network,'payment_detected',i.created_at,i.expires_at,paid_time);
 insert into public.premium_payments(order_id,network,tx_hash,sender_wallet,receiver_wallet,jetton_master,amount,chain_status,admin_confirmed,chain_timestamp)
 values(i.id,i.network,event_key,p_evidence->>'sender',i.receiver,i.token_identifier,i.amount_micros::numeric/1000000,'confirmed',false,paid_time);
 insert into public.v4_premium_stablecoin_receipts(invoice_id,network,event_id,evidence) values(i.id,i.network,p_event_id,p_evidence);
 return i.id;
end $$;
revoke all on function public.v4_promote_premium_evm_payment(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.v4_promote_premium_evm_payment(uuid,text,jsonb) to service_role;
commit;
