begin;
create or replace function public.v4_promote_premium_ton_payment(p_invoice_id uuid,p_event_id text,p_evidence jsonb)
returns uuid language plpgsql security invoker set search_path=public,pg_temp as $$
declare i public.v4_premium_stablecoin_invoices%rowtype; existing public.v4_premium_stablecoin_receipts%rowtype; paid_time timestamptz; event_key text;
begin
 select * into i from public.v4_premium_stablecoin_invoices where id=p_invoice_id for update;
 if not found or (i.network<>'TON' or i.currency<>'USDT' or i.token_identifier<>'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs') then raise exception 'invalid invoice'; end if;
 if p_event_id !~ '^[0-9a-f]{64}:[0-9]+ or p_evidence->>'eventId' is distinct from p_event_id or p_evidence->>'network' is distinct from i.network or p_evidence->>'amountMicros' is distinct from i.amount_micros::text or p_evidence->>'token' is distinct from i.token_identifier or p_evidence->>'receiver' is distinct from i.receiver or coalesce(p_evidence->>'sender','') !~ '^41[0-9a-f]{40} then raise exception 'invalid evidence binding'; end if;
 paid_time:=(p_evidence->>'chainTimestamp')::timestamptz;
 if paid_time is null or paid_time<i.created_at or paid_time>i.expires_at then raise exception 'outside payment window'; end if;
 select * into existing from public.v4_premium_stablecoin_receipts where invoice_id=i.id;
 if found then
  if existing.event_id<>p_event_id or existing.evidence<>p_evidence then raise exception 'different payment already accepted'; end if;
  return i.id;
 end if;
 if exists(select 1 from public.premium_payments p where lower(p.tx_hash) in (split_part(p_event_id,':',1),'0x'||split_part(p_event_id,':',1))) then raise exception 'legacy transaction already recorded'; end if;
 event_key:=i.network||':'||p_event_id;
 insert into public.premium_orders(id,order_no,user_id,buyer_wallet,recipient_username,plan_id,plan_name,market_usd,usd_amount,gram_usd_rate,gram_amount,payment_address,payment_method,status,created_at,expires_at,paid_at)
 values(i.id,'SC-'||i.id::text,i.user_id,i.buyer_wallet,i.recipient_username,i.plan_id,case i.plan_id when 'quarter' then '3 months' when 'half-year' then '6 months' else '12 months' end,i.base_usd,i.base_usd,1,i.amount_micros::numeric/1000000,i.receiver,i.currency||'_'||i.network,'payment_detected',i.created_at,i.expires_at,paid_time);
 insert into public.premium_payments(order_id,network,tx_hash,sender_wallet,receiver_wallet,jetton_master,amount,chain_status,admin_confirmed,chain_timestamp)
 values(i.id,i.network,event_key,p_evidence->>'sender',i.receiver,i.token_identifier,i.amount_micros::numeric/1000000,'confirmed',false,paid_time);
 insert into public.v4_premium_stablecoin_receipts(invoice_id,network,event_id,evidence) values(i.id,i.network,p_event_id,p_evidence);
 return i.id;
end $$;
revoke all on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) to service_role;
update public.v4_premium_stablecoin_routes set token_identifier='EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs' where currency='USDT' and network='TON' and token_identifier is null and not enabled;
commit;
 or p_evidence->>'eventId' is distinct from p_event_id or p_evidence->>'network' is distinct from i.network or p_evidence->>'amountMicros' is distinct from i.amount_micros::text or p_evidence->>'token' is distinct from lower(i.token_identifier) or p_evidence->>'receiver' is distinct from lower(i.receiver) or coalesce(p_evidence->>'sender','') !~ '^0x[0-9a-f]{40}$' then raise exception 'invalid evidence binding'; end if;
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
revoke all on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) to service_role;
commit;
 then raise exception 'invalid evidence binding'; end if;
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
revoke all on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) to service_role;
commit;
 or p_evidence->>'eventId' is distinct from p_event_id or p_evidence->>'network' is distinct from i.network or p_evidence->>'amountMicros' is distinct from i.amount_micros::text or p_evidence->>'token' is distinct from lower(i.token_identifier) or p_evidence->>'receiver' is distinct from lower(i.receiver) or coalesce(p_evidence->>'sender','') !~ '^0x[0-9a-f]{40}$' then raise exception 'invalid evidence binding'; end if;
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
revoke all on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.v4_promote_premium_ton_payment(uuid,text,jsonb) to service_role;
commit;
