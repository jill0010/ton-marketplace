begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100999000161','777','arbfixture','Fixture');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano,state,ended_at)
values('10000000-0000-4000-8000-000000000161',gen_random_uuid(),'-100999000161','arbfixture','777','888','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000,'pilot_locked',now());
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state,observation,observed_at)
values('10000000-0000-4000-8000-000000000161','-100999000161',-3,'0:'||repeat('d',64),repeat('e',64),repeat('f',64),now(),'delivery_review','recipient_owner',now());
set local role authenticated;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $fn$ begin
 begin perform public.v4_channel_admin_set_arbitration('10000000-0000-4000-8000-000000000161','pending','Fixture review',gen_random_uuid());raise exception 'MFA bypass';exception when insufficient_privilege then null;end;
end $fn$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
select public.v4_channel_admin_set_arbitration('10000000-0000-4000-8000-000000000161','pending','Fixture review',gen_random_uuid());
reset role;
do $fn$ begin
 if public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000161','settlement') then raise exception 'Pending bypass';end if;
end $fn$;
set local role authenticated;
do $fn$ begin
 begin perform public.v4_channel_admin_set_arbitration('10000000-0000-4000-8000-000000000161','refund','Fixture wrong result',gen_random_uuid());raise exception 'Refund bypass';exception when raise_exception then if sqlerrm<>'Refund protection required' then raise;end if;end;
end $fn$;
select public.v4_channel_admin_set_arbitration('10000000-0000-4000-8000-000000000161','settlement','Fixture evidence',gen_random_uuid());
reset role;
do $fn$ begin
 if not public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000161','settlement') then raise exception 'Approval failed';end if;
end $fn$;
set local role authenticated;
select public.v4_channel_admin_set_execution_hold('admin_money',true,'Fixture money pause',gen_random_uuid());
reset role;
do $fn$ begin if public.v4_channel_execution_clear('10000000-0000-4000-8000-000000000161','settlement') then raise exception 'Admin pause bypass';end if;end $fn$;
set local role authenticated;
select public.v4_channel_admin_set_execution_hold('admin_money',false,'Fixture money resume',gen_random_uuid());
do $fn$ begin
 begin perform public.v4_channel_admin_request_ops('10000000-0000-4000-8000-000000000161','compensation','1','Fixture request',gen_random_uuid());raise exception 'Zero budget bypass';exception when raise_exception then if sqlerrm<>'Operating budget exceeded' then raise;end if;end;
end $fn$;
select public.v4_channel_admin_set_ops_budget('10000000','Fixture cap',gen_random_uuid());
select public.v4_channel_admin_request_ops('10000000-0000-4000-8000-000000000161','compensation','6000000','Fixture request','10000000-0000-4000-8000-000000000162');
do $fn$ begin
 if public.v4_channel_admin_arbitration_snapshot(null)->>'reserved_nano' is distinct from '6000000' then raise exception 'Wrong reservation';end if;
 begin perform public.v4_channel_admin_request_ops('10000000-0000-4000-8000-000000000161','gas_shortfall','5000000','Fixture request',gen_random_uuid());raise exception 'Budget bypass';exception when raise_exception then if sqlerrm<>'Operating budget exceeded' then raise;end if;end;
end $fn$;
select public.v4_channel_admin_cancel_ops('10000000-0000-4000-8000-000000000162','Fixture cancel',gen_random_uuid());
do $fn$ begin if public.v4_channel_admin_arbitration_snapshot(null)->>'reserved_nano' is distinct from '0' then raise exception 'Budget not released';end if;end $fn$;
reset role;
do $fn$ begin
 if (select state from public.v4_offchain_delivery where order_id='10000000-0000-4000-8000-000000000161')<>'delivery_review' then raise exception 'Order mutated';end if;
 if has_table_privilege('service_role','v4_channel_admin_private.ops_requests','SELECT') then raise exception 'Excessive grants';end if;
end $fn$;
rollback;
