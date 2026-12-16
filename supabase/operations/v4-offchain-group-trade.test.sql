begin;
-- Disposable CI fixture only. No actual Telegram or payment transactions.
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,chat_type)
values('-100999030001','987650030001','groupfixture','Group fixture','supergroup'),
('-100999030002','987650030002','groupfixture2','Group fixture 2','supergroup'),
('-100999030003','987650030003','groupfixture3','Group fixture 3','supergroup');
set local role service_role;
do $fn$ begin
 if public.v4_offchain_group_trade_enabled() then raise exception 'group gate open';end if;
 if has_table_privilege('service_role','private.v4_offchain_group_trade_policy','UPDATE') or has_function_privilege('anon','public.v4_offchain_group_trade_enabled()','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_group_trade_enabled()','EXECUTE') then raise exception 'group policy privilege';end if;
 begin update public.v4_offchain_channels set state='listed',price_nano=100000000,payout_wallet='0:'||repeat('a',64) where chat_id='-100999030001';raise exception 'group listing bypass';exception when others then if sqlerrm<>'Group trade not released' then raise;end if;end;
 begin update public.v4_offchain_channels set chat_type='channel' where chat_id='-100999030001';raise exception 'asset type bypass';exception when others then if sqlerrm<>'Asset identity immutable' then raise;end if;end;
end $fn$;
reset role;
update private.v4_offchain_group_trade_policy set enabled=true where singleton;
set local role service_role;
update public.v4_offchain_channels set state='listed',price_nano=100000000,payout_wallet='0:'||repeat('a',64) where chat_id in ('-100999030001','-100999030002');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('10000000-0000-4000-8000-000000030001',gen_random_uuid(),'-100999030001','groupfixture','987650030001','987650030004','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',100000000);
do $fn$ declare rev uuid; fresh uuid;
begin
 if public.v4_offchain_catalog('-100999030001',0)->0->>'chat_type' is distinct from 'supergroup' then raise exception 'group catalog missing';end if;
 select revision into rev from public.v4_offchain_channels where chat_id='-100999030001';
 if not public.v4_offchain_observe('-100999030001',rev,'verified') then raise exception 'group observation failed';end if;
 if public.v4_offchain_observe('-100999030001',rev,'bot_required') then raise exception 'stale observation applied';end if;
 select revision into fresh from public.v4_offchain_channels where chat_id='-100999030001';
 if not public.v4_offchain_observe('-100999030001',fresh,'bot_required') then raise exception 'group removal failed';end if;
 if not exists(select 1 from public.v4_offchain_channels where chat_id='-100999030001' and state='delisted' and price_nano=100000000 and payout_wallet='0:'||repeat('a',64)) then raise exception 'group removal changed terms';end if;
 if not exists(select 1 from public.v4_offchain_orders where id='10000000-0000-4000-8000-000000030001' and state='invalidated') then raise exception 'unpaid reservation not invalidated';end if;
 if jsonb_array_length(public.v4_offchain_catalog('-100999030001',0))<>0 then raise exception 'removed group visible';end if;
end $fn$;
reset role;
-- Group testnet enrollment and immutable party/asset binding are the existing path.
insert into public.v4_offchain_testnet_pilot(chat_id,seller_id,buyer_id,recipient_id,recipient_username,seller_wallet,buyer_wallet,price_nano)
values('-100999030003','987650030003','987650030005','987650030005','recipient','0:'||repeat('c',64),'0:'||repeat('d',64),100000000);
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,recipient_telegram_id,price_nano,state,ended_at)
values('10000000-0000-4000-8000-000000030003',gen_random_uuid(),'-100999030003','groupfixture3','987650030003','987650030005','0:'||repeat('d',64),'0:'||repeat('c',64),'recipient','987650030005',100000000,'pilot_locked',now());
update public.v4_offchain_testnet_pilot set order_id='10000000-0000-4000-8000-000000030003' where chat_id='-100999030003';
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at)
values('10000000-0000-4000-8000-000000030003','-100999030003',-3,'0:'||repeat('e',64),repeat('f',64),repeat('1',64),now());
update public.v4_offchain_channels set state='suspended' where chat_id='-100999030003';
update private.v4_offchain_group_trade_policy set enabled=false where singleton;
set local role service_role;
do $fn$ declare oid uuid:='10000000-0000-4000-8000-000000030003'; rev uuid; j jsonb;
begin
 if not exists(select 1 from public.v4_offchain_channels where chat_id='-100999030002' and state='suspended' and reason='group_policy_disabled') then raise exception 'group closure failed';end if;
 if jsonb_array_length(public.v4_offchain_catalog('-100999030002',0))<>0 then raise exception 'closed group visible';end if;
 j:=public.v4_offchain_delivery_due_for_pilot(oid);
 if j->0->>'chat_type' is distinct from 'supergroup' then raise exception 'funded group observation lost';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 if not public.v4_offchain_delivery_observe(oid,rev,'unknown') then raise exception 'unknown observation failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='disputed' and observation='unknown' and recipient_seen_at is null) then raise exception 'unknown observation unsafe';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 if not public.v4_offchain_delivery_observe(oid,rev,'recipient_owner') then raise exception 'recipient proof failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='delivery_review' and recipient_seen_at is not null) then raise exception 'delivery review missing';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 if not public.v4_offchain_delivery_observe(oid,rev,'seller_owner') then raise exception 'subsequent observation failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='disputed') then raise exception 'recipient history lost';end if;
end $fn$;
reset role;
alter schema v4_channel_admin_private rename to v4_channel_admin_private_fixture_hidden;
do $fn$ begin
 if private.v4_offchain_group_admin_ready() or public.v4_offchain_group_trade_enabled() then raise exception 'missing administrator controls admitted';end if;
 begin update private.v4_offchain_group_trade_policy set enabled=true where singleton;raise exception 'missing administrator controls bypass';exception when others then if sqlerrm<>'Group administrator controls not installed' then raise;end if;end;
end $fn$;
rollback;
