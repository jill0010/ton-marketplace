-- Real promotion and fast policy SQL on a disposable database. Never run on production.
begin;
insert into auth.users values('10000000-0000-0000-0000-000000000001');
update public.v4_premium_stablecoin_routes set token_identifier='0x'||repeat('a',40) where network='ETH' and currency='USDT';
insert into public.v4_premium_stablecoin_invoices(id,user_id,buyer_wallet,request_id,recipient_username,plan_id,currency,network,receiver,token_identifier,base_usd,amount_micros,created_at,expires_at)
select ('20000000-0000-0000-0000-00000000000'||n)::uuid,'10000000-0000-0000-0000-000000000001','0:'||repeat('a',64),('30000000-0000-0000-0000-00000000000'||n)::uuid,'testuser','quarter','USDT','ETH',r.receiver,r.token_identifier,30,case n when 1 then 30000000 when 2 then 30000001 when 3 then 51000000 else 30000003 end,case when n=4 then now()-interval '1 minute' else now() end,now()+interval '30 minutes'
from generate_series(1,4) n cross join public.v4_premium_stablecoin_routes r where r.network='ETH' and r.currency='USDT';
create function pg_temp.proof(i uuid,h text) returns jsonb language sql as $$
 select jsonb_build_object('eventId',h||':0','txHash',h,'blockHash','0x'||repeat('b',64),'sender','0x'||repeat('2',40),'chainTimestamp',now(),'amountMicros',amount_micros::text,'token',lower(token_identifier),'receiver',lower(receiver),'network','ETH') from public.v4_premium_stablecoin_invoices where id=i;
$$;
do $$
declare
 a uuid:='20000000-0000-0000-0000-000000000001';b uuid:='20000000-0000-0000-0000-000000000002';c uuid:='20000000-0000-0000-0000-000000000003';d uuid:='20000000-0000-0000-0000-000000000004';
 actor uuid:='0744f173-3f36-438f-b265-9cb3be95ad78';
 h1 text:='0x'||repeat('1',64);h2 text:='0x'||repeat('2',64);bh text:='0x'||repeat('b',64);
 job jsonb; k uuid; rejected boolean;
begin
 if has_function_privilege('anon','public.v4_promote_premium_fast_eth(uuid,text,jsonb,bigint,integer)','execute') or has_function_privilege('authenticated','public.v4_admin_premium_fast_settings(uuid,boolean,bigint,bigint,integer)','execute') then raise exception 'public permission leak';end if;
 if public.v4_premium_fast_candidate(a) is not null then raise exception 'enabled by default';end if;
 perform public.v4_admin_premium_fast_settings(actor,true,50000000,50000000,6);
 if public.v4_premium_fast_candidate(a) is distinct from 6 or public.v4_premium_fast_candidate(c) is not null or public.v4_premium_fast_candidate(d) is not null then raise exception 'policy or cutoff failed';end if;
 if public.v4_promote_premium_fast_eth(a,h1||':0',pg_temp.proof(a,h1),100,6) is distinct from a then raise exception 'promotion failed';end if;
 if public.v4_promote_premium_fast_eth(a,h1||':0',pg_temp.proof(a,h1),100,6) is not null then raise exception 'duplicate promoted';end if;
 if public.v4_promote_premium_fast_eth(b,h2||':0',pg_temp.proof(b,h2),101,6) is not null then raise exception 'cap exceeded';end if;
 if (select count(*) from public.premium_payments)<>1 then raise exception 'unexpected payments';end if;
 rejected:=false;begin update public.premium_orders set status='refund_requested' where id=a;exception when others then rejected:=true;end;
 if not rejected then raise exception 'provisional refund accepted';end if;
 job:=public.v4_claim_premium_fast_review();k:=(job->'receipt'->>'lease_id')::uuid;
 if not public.v4_finish_premium_fast_review(a,k,'error',null) then raise exception 'error review failed';end if;
 if public.v4_premium_fast_available() then raise exception 'unhealthy monitor accepted';end if;
 rejected:=false;begin update public.premium_orders set status='processing' where id=a;exception when others then rejected:=true;end;
 if not rejected then raise exception 'unhealthy delivery accepted';end if;
 update public.v4_premium_fast_receipts set next_check_at=now() where invoice_id=a;
 job:=public.v4_claim_premium_fast_review();k:=(job->'receipt'->>'lease_id')::uuid;
 if not public.v4_finish_premium_fast_review(a,k,'finalized',bh) then raise exception 'finality review failed';end if;
 if not public.v4_premium_fast_available() then raise exception 'finality did not restore availability';end if;
 if public.v4_promote_premium_fast_eth(b,h2||':0',pg_temp.proof(b,h2),101,6) is distinct from b then raise exception 'released cap not reusable';end if;
 job:=public.v4_claim_premium_fast_review();k:=(job->'receipt'->>'lease_id')::uuid;
 if not public.v4_finish_premium_fast_review(b,k,'reorg','0x'||repeat('c',64)) then raise exception 'reorg review failed';end if;
 if (select enabled from public.v4_premium_fast_policy) or (select status from public.premium_orders where id=b)<>'exception' or (select chain_status from public.premium_payments where order_id=b)<>'exception' or public.v4_premium_fast_available() then raise exception 'reorg quarantine failed';end if;
 if (select count(*) from public.v4_premium_stablecoin_receipts)<>2 or (select count(*) from public.premium_order_logs where action='fast_payment_reorg')<>1 then raise exception 'audit evidence lost';end if;
 rejected:=false;begin perform public.v4_admin_premium_fast_settings(actor,true,50000000,500000000,6);exception when others then rejected:=true;end;
 if not rejected then raise exception 'unresolved reorg re-enabled';end if;
 job:=public.v4_claim_premium_fast_review();k:=(job->'receipt'->>'lease_id')::uuid;
 if not public.v4_finish_premium_fast_review(b,k,'alerted',null) then raise exception 'alert update failed';end if;
 if (select alert_sent_at from public.v4_premium_fast_receipts where invoice_id=b) is null then raise exception 'alert tracking failed';end if;
end $$;
rollback;
