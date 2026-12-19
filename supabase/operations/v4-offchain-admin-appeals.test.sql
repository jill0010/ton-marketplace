begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100999000125','222','appealfixture','Appeal fixture');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('10000000-0000-4000-8000-000000000005',gen_random_uuid(),'-100999000125','appealfixture','222','333','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000);
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at)
values('10000000-0000-4000-8000-000000000005','-100999000125',-3,'0:'||repeat('c',64),repeat('d',64),repeat('e',64),now());
insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,verified_at,expires_at)
values('10000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000007','333','333',now(),now()+interval '1 hour'),
('10000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000009','222','222',now(),now()+interval '1 hour'),
('10000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000011','444','444',now(),now()+interval '1 hour');
set local role service_role;
do $fn$
declare oid uuid:='10000000-0000-4000-8000-000000000005'; sid uuid:='10000000-0000-4000-8000-000000000006'; actor uuid:='10000000-0000-4000-8000-000000000007'; rid uuid:='10000000-0000-4000-8000-000000000012';
begin
 if not public.v4_offchain_submit_appeal(actor,sid,'333',now(),oid,rid,'Buyer evidence',null) or not public.v4_offchain_submit_appeal(actor,sid,'333',now(),oid,rid,'Buyer evidence',null) then raise exception 'Submit failed';end if;
 if jsonb_array_length(public.v4_offchain_customer_appeals(actor,sid,'333',now(),oid))<>1 then raise exception 'Idempotency failed';end if;
 if jsonb_array_length(public.v4_offchain_customer_appeals('10000000-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000000008','222',now(),oid))<>0 then raise exception 'Other participant evidence leaked';end if;
 begin perform public.v4_offchain_customer_appeals('10000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000010','444',now(),oid);raise exception 'Cross-order read';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_submit_appeal(actor,sid,'333',now(),oid,gen_random_uuid(),'Invalid image','aGVsbG8=');raise exception 'Invalid image accepted';exception when raise_exception then if sqlerrm<>'Invalid JPEG evidence' then raise;end if;end;
end $fn$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $fn$
begin
 if jsonb_array_length(public.v4_channel_admin_snapshot('orders','appeals','appealfixture',0)->'items')<>1 then raise exception 'Inbox missing';end if;
 begin perform public.v4_channel_admin_decide_appeal('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000012',gen_random_uuid(),'accepted','Review message');raise exception 'MFA bypass';exception when insufficient_privilege then null;end;
end $fn$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
select public.v4_channel_admin_decide_appeal('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000013','accepted','Review message');
do $fn$ begin
 if jsonb_array_length(public.v4_channel_admin_snapshot('orders','appeals','appealfixture',0)->'items')<>0 then raise exception 'Inbox did not close';end if;
 if public.v4_channel_admin_appeals('10000000-0000-4000-8000-000000000005')->0->>'outcome' is distinct from 'accepted' then raise exception 'Decision missing';end if;
end $fn$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000014',true);
do $fn$ begin
 begin perform public.v4_channel_admin_appeals('10000000-0000-4000-8000-000000000005');raise exception 'Admin access bypass';exception when insufficient_privilege then null;end;
end $fn$;
reset role;
set local role service_role;
do $fn$ begin
 if public.v4_offchain_customer_appeals('10000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000006','333',now(),'10000000-0000-4000-8000-000000000005')->0->>'decision_message' is distinct from 'Review message' then raise exception 'Decision not visible';end if;
end $fn$;
reset role;
do $fn$ begin
 if (select state from public.v4_offchain_delivery where order_id='10000000-0000-4000-8000-000000000005')<>'awaiting_delivery' then raise exception 'Appeal mutated delivery';end if;
 if has_table_privilege('service_role','v4_channel_admin_private.appeals','SELECT') or has_function_privilege('authenticated','public.v4_offchain_customer_appeals(uuid,uuid,text,timestamptz,uuid)','EXECUTE') then raise exception 'Excessive grants';end if;
end $fn$;
rollback;
