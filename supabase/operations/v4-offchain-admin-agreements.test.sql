begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100999000171','222','agreementfixture','Fixture');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano,state,ended_at)
values('10000000-0000-4000-8000-000000000171',gen_random_uuid(),'-100999000171','agreementfixture','222','333','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000,'pilot_locked',now());
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at)
values('10000000-0000-4000-8000-000000000171','-100999000171',-3,'0:'||repeat('c',64),repeat('d',64),repeat('e',64),now()-interval '2 days');
insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,verified_at,expires_at)
values('10000000-0000-4000-8000-000000000172','10000000-0000-4000-8000-000000000173','333','333',now(),now()+interval '1 hour'),
('10000000-0000-4000-8000-000000000174','10000000-0000-4000-8000-000000000175','222','222',now(),now()+interval '1 hour');
set local role service_role;
select public.v4_offchain_propose_agreement('10000000-0000-4000-8000-000000000173','10000000-0000-4000-8000-000000000172','333',now(),'10000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000176','extend',2,null,'Fixture extension');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
do $fn$ begin
 begin perform public.v4_channel_admin_decide_agreement('10000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000176',true,'Fixture approval',gen_random_uuid());raise exception 'One-sided approval';exception when raise_exception then if sqlerrm<>'Both active consents required' then raise;end if;end;
end $fn$;
reset role;
set local role service_role;
select public.v4_offchain_vote_agreement('10000000-0000-4000-8000-000000000175','10000000-0000-4000-8000-000000000174','222',now(),'10000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000176',gen_random_uuid(),true);
reset role;
set local role authenticated;
select public.v4_channel_admin_decide_agreement('10000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000176',true,'Fixture approval',gen_random_uuid());
reset role;
do $fn$ begin
 if v4_channel_admin_private.delivery_deadline('10000000-0000-4000-8000-000000000171') is distinct from now()+interval '7 days' then raise exception 'Incorrect extension';end if;
 if (select cancellation_requested_at from public.v4_offchain_delivery where order_id='10000000-0000-4000-8000-000000000171') is not null then raise exception 'Cancellation changed';end if;
end $fn$;
set local role service_role;
do $fn$ begin
 begin perform public.v4_offchain_propose_agreement('10000000-0000-4000-8000-000000000173','10000000-0000-4000-8000-000000000172','333',now(),'10000000-0000-4000-8000-000000000171',gen_random_uuid(),'split',null,'10000001','Fixture split');raise exception 'Overfunded split';exception when raise_exception then if sqlerrm<>'Split exceeds principal' then raise;end if;end;
end $fn$;
select public.v4_offchain_propose_agreement('10000000-0000-4000-8000-000000000173','10000000-0000-4000-8000-000000000172','333',now(),'10000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000177','split',null,'3000000','Fixture split');
select public.v4_offchain_vote_agreement('10000000-0000-4000-8000-000000000175','10000000-0000-4000-8000-000000000174','222',now(),'10000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000177',gen_random_uuid(),true);
reset role;
set local role authenticated;
do $fn$ begin
 begin perform public.v4_channel_admin_decide_agreement('10000000-0000-4000-8000-000000000171','10000000-0000-4000-8000-000000000177',true,'Fixture approval',gen_random_uuid());raise exception 'Legacy split approved';exception when raise_exception then if sqlerrm<>'Legacy escrow does not support split payout' then raise;end if;end;
end $fn$;
reset role;
do $fn$ begin if has_table_privilege('service_role','v4_channel_admin_private.agreements','SELECT') then raise exception 'Private ledger exposed';end if;end $fn$;
rollback;
