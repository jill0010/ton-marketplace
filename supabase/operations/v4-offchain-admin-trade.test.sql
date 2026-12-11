begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
values('-100999000141','777','tradefixture','Fixture','listed',10000000,'0:'||repeat('a',64));
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('10000000-0000-4000-8000-000000000141',gen_random_uuid(),'-100999000141','tradefixture','777','888','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000);
set local role authenticated;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $fn$ begin
 begin perform public.v4_channel_admin_set_trade_policy('20000000',250,(public.v4_channel_admin_trade_snapshot()->'policy'->>'revision')::uuid,'Fixture fee change',gen_random_uuid());raise exception 'MFA bypass';exception when insufficient_privilege then null;end;
end $fn$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
select public.v4_channel_admin_set_trade_policy('20000000',250,(public.v4_channel_admin_trade_snapshot()->'policy'->>'revision')::uuid,'Fixture fee change',gen_random_uuid());
reset role;
set local role service_role;
do $fn$ begin
 if jsonb_array_length(public.v4_offchain_catalog('-100999000141',0))<>0 then raise exception 'Below minimum visible';end if;
 if (select fee_bps from public.v4_offchain_orders where id='10000000-0000-4000-8000-000000000141')<>0 then raise exception 'Existing fee changed';end if;
 begin update public.v4_offchain_orders set fee_bps=250 where id='10000000-0000-4000-8000-000000000141';raise exception 'Fee mutation bypass';exception when raise_exception then if sqlerrm<>'Order fee is immutable' then raise;end if;end;
 begin insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet) values('-100999000142','777','lowfixture','Fixture','listed',10000000,'0:'||repeat('a',64));raise exception 'Minimum bypass';exception when raise_exception then if sqlerrm<>'Channel price below minimum' then raise;end if;end;
end $fn$;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet) values('-100999000143','777','newfixture','Fixture','listed',30000000,'0:'||repeat('a',64));
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('10000000-0000-4000-8000-000000000143',gen_random_uuid(),'-100999000143','newfixture','777','889','0:'||repeat('c',64),'0:'||repeat('a',64),'buyer',30000000);
do $fn$ begin if (select fee_bps from public.v4_offchain_orders where id='10000000-0000-4000-8000-000000000143')<>250 then raise exception 'New fee not bound';end if;end $fn$;
reset role;
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at)
values('10000000-0000-4000-8000-000000000141','-100999000141',-3,'0:'||repeat('d',64),repeat('e',64),repeat('f',64),now());
insert into v4_channel_admin_private.appeals(id,order_id,telegram_id,side,message) values('10000000-0000-4000-8000-000000000144','10000000-0000-4000-8000-000000000141','888','buyer','Private evidence');
set local role service_role;
do $fn$ declare n jsonb; oid uuid:='10000000-0000-4000-8000-000000000141';
begin
 if public.v4_channel_claim_customer_notice(oid,array['777']) is not null then raise exception 'Unapproved recipient';end if;
 n:=public.v4_channel_claim_customer_notice(oid,array['888']);
 if n->>'kind' is distinct from 'appeal_received' or n->>'recipient_id' is distinct from '888' or n?'message' then raise exception 'Bad notice';end if;
 if public.v4_channel_claim_customer_notice(oid,array['888']) is not null then raise exception 'Duplicate lease';end if;
 if public.v4_channel_finish_customer_notice((n->>'event_id')::uuid,n->>'kind',gen_random_uuid(),true) then raise exception 'Wrong lease accepted';end if;
 if not public.v4_channel_finish_customer_notice((n->>'event_id')::uuid,n->>'kind',(n->>'lease_id')::uuid,true) then raise exception 'Ack failed';end if;
 if public.v4_channel_claim_customer_notice(oid,array['888']) is not null then raise exception 'Already sent reclaimed';end if;
end $fn$;
reset role;
do $fn$ begin
 if (select cancellation_notice_at from public.v4_offchain_delivery where order_id='10000000-0000-4000-8000-000000000141') is not null then raise exception 'Cancellation protection changed';end if;
 if has_table_privilege('service_role','v4_channel_admin_private.customer_notices','SELECT') or has_function_privilege('authenticated','public.v4_channel_claim_customer_notice(uuid,text[])','EXECUTE') then raise exception 'Excessive grants';end if;
end $fn$;
rollback;
