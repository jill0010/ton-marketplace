begin;
-- Isolated synthetic receipts only. No network or signing.
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) select '-10099900013'||n,'777','faultfixture'||n,'Fixture' from generate_series(1,7)n;
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano,state,ended_at)
select ('10000000-0000-4000-8000-00000000010'||n)::uuid,gen_random_uuid(),'-10099900013'||n,'faultfixture'||n,'777',(800+n)::text,'0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000,'refunded',now() from generate_series(1,6)n;
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state)
select ('10000000-0000-4000-8000-00000000010'||n)::uuid,'-10099900013'||n,-3,'0:'||lpad(n::text,64,'0'),lpad((10+n)::text,64,'0'),lpad((20+n)::text,64,'0'),now(),'refunded' from generate_series(1,6)n;
insert into public.v4_offchain_testnet_refunds(order_id,network_global_id,vault,statement_hash,dispatch_tx_hash,buyer_tx_hash,evidence_hash,evidence)
select ('10000000-0000-4000-8000-00000000010'||n)::uuid,-3,'0:'||lpad(n::text,64,'0'),lpad((30+n)::text,64,'0'),lpad((40+n)::text,64,'0'),lpad((50+n)::text,64,'0'),lpad((60+n)::text,64,'0'),'{}'::jsonb from generate_series(1,6)n;
set local role authenticated;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $fn$ begin
 begin perform public.v4_channel_admin_record_fault('10000000-0000-4000-8000-000000000101','seller_fault','Fixture evidence',gen_random_uuid());raise exception 'MFA bypass';exception when insufficient_privilege then null;end;
end $fn$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
do $fn$ declare n integer; oid uuid; s jsonb;
begin
 for n in 1..6 loop
  oid:=('10000000-0000-4000-8000-00000000010'||n)::uuid;
  perform public.v4_channel_admin_record_fault(oid,'seller_fault','Fixture evidence',gen_random_uuid());
  s:=public.v4_channel_admin_reputation('777',oid)->'stats';
  if (s->>'seller_faults')::int<>n or (s->>'enforced')::boolean then raise exception 'Wrong count or default enforcement';end if;
  if (s->>'level') is distinct from (case when n<3 then 'warning' when n<6 then 'temporary' else 'indefinite' end) then raise exception 'Wrong penalty stage';end if;
 end loop;
 perform public.v4_channel_admin_record_fault(oid,'no_seller_fault','Fixture correction',gen_random_uuid());
 if (public.v4_channel_admin_reputation('777',oid)->'stats'->>'seller_faults')::int<>5 then raise exception 'Correction failed';end if;
end $fn$;
select public.v4_channel_admin_set_reputation_policy(true,false,30,3,4,5,6,'Fixture enable enforcement',gen_random_uuid());
reset role;
set local role service_role;
do $fn$ begin
 if not v4_channel_admin_private.blocked('listing','-100999000137','777') then raise exception 'Penalty not enforced';end if;
 begin update public.v4_offchain_channels set state='listed',price_nano=10000000,payout_wallet='0:'||repeat('a',64) where chat_id='-100999000137';raise exception 'Listing bypass';exception when raise_exception then if sqlerrm<>'Channel listing restricted' then raise;end if;end;
end $fn$;
reset role;
set local role authenticated;
select public.v4_channel_admin_set_reputation_policy(false,false,30,3,4,5,6,'Fixture disable enforcement',gen_random_uuid());
reset role;
set local role service_role;
do $fn$ begin if v4_channel_admin_private.blocked('listing','-100999000137','777') then raise exception 'Policy disabled but still enforced';end if;end $fn$;
reset role;
do $fn$ begin if has_table_privilege('service_role','v4_channel_admin_private.fault_events','SELECT') then raise exception 'Excessive grants';end if;end $fn$;
rollback;
