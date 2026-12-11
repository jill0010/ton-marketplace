begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100999000151','777','holdfixture','Fixture'),('-100999000152','777','holdfixture2','Fixture');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano,state,ended_at)
values('10000000-0000-4000-8000-000000000151',gen_random_uuid(),'-100999000151','holdfixture','777','888','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000,'pilot_locked',now()),
('10000000-0000-4000-8000-000000000152',gen_random_uuid(),'-100999000152','holdfixture2','777','889','0:'||repeat('c',64),'0:'||repeat('a',64),'buyer',10000000,'pilot_locked',now());
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state,observation)
values('10000000-0000-4000-8000-000000000151','-100999000151',-3,'0:'||repeat('d',64),repeat('e',64),repeat('f',64),now(),'delivery_review','recipient_owner'),
('10000000-0000-4000-8000-000000000152','-100999000152',-3,'0:'||repeat('1',64),repeat('2',64),repeat('3',64),now(),'refund_review','seller_owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $fn$ begin
 begin perform public.v4_channel_admin_set_execution_hold('refund',true,'Fixture hold',gen_random_uuid());raise exception 'MFA bypass';exception when insufficient_privilege then null;end;
end $fn$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
select public.v4_channel_admin_set_execution_hold('refund',true,'Fixture hold',gen_random_uuid());
reset role;
do $fn$ begin
 if public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000152','refund') then raise exception 'Refund pause bypass';end if;
 if not public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000151','settlement') then raise exception 'Settlement incorrectly paused';end if;
 if public.v4_channel_admit_dispatch('10000000-0000-4000-8000-000000000152','refund',repeat('a',64)) then raise exception 'Paused admission';end if;
end $fn$;
set local role authenticated;
select public.v4_channel_admin_set_execution_hold('refund',false,'Fixture resume',gen_random_uuid());
select public.v4_channel_admin_set_execution_hold('order:10000000-0000-4000-8000-000000000151',true,'Fixture freeze',gen_random_uuid());
reset role;
do $fn$ begin
 if public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000151','settlement') then raise exception 'Order freeze bypass';end if;
 if not public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000152','refund') then raise exception 'Refund resume failed';end if;
 if not public.v4_channel_admit_dispatch('10000000-0000-4000-8000-000000000152','refund',repeat('a',64)) then raise exception 'Admission failed';end if;
 if public.v4_channel_admit_dispatch('10000000-0000-4000-8000-000000000152','refund',repeat('a',64)) then raise exception 'Repeat admission';end if;
end $fn$;
set local role authenticated;
do $fn$ begin
 begin perform public.v4_channel_admin_set_execution_hold('order:10000000-0000-4000-8000-000000000152',true,'Fixture freeze',gen_random_uuid());raise exception 'Admitted freeze bypass';exception when raise_exception then if sqlerrm<>'Dispatch already admitted; reconcile only' then raise;end if;end;
end $fn$;
select public.v4_channel_admin_set_execution_hold('order:10000000-0000-4000-8000-000000000151',false,'Fixture resume',gen_random_uuid());
reset role;
do $fn$ begin
 if not public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000151','settlement') then raise exception 'Unfreeze failed';end if;
 if has_function_privilege('authenticated','public.v4_channel_admit_dispatch(uuid,text,text)','EXECUTE') or has_function_privilege('service_role','public.v4_channel_admit_dispatch(uuid,text,text)','EXECUTE') then raise exception 'Admission accessible';end if;
 if (select state from public.v4_offchain_delivery where order_id='10000000-0000-4000-8000-000000000152')<>'refund_review' then raise exception 'Admission changed delivery state';end if;
end $fn$;
rollback;
