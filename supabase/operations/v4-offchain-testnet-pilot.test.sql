begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); rs uuid:=gen_random_uuid(); pilot_order_id uuid; rev uuid; t timestamptz:=clock_timestamp(); failed boolean;
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at) values
 (s,a,'333','333','buyer',t,t+interval '1 hour'),(rs,r,'444','444','recipient',t,t+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state) values('-100987654321','222','testchannel','Test','draft') returning revision into rev;
 insert into public.v4_offchain_testnet_pilot(chat_id,seller_id,buyer_id,recipient_id,recipient_username,seller_wallet,buyer_wallet,price_nano)
 values('-100987654321','222','333','444','recipient','0:'||repeat('a',64),'0:'||repeat('b',64),10000000);
 if jsonb_array_length(public.v4_offchain_testnet_offer('333'))<>1 or jsonb_array_length(public.v4_offchain_testnet_offer('444'))<>0 then raise exception 'Offer visibility';end if;
 failed:=false;
 begin perform public.v4_offchain_lock_testnet_pilot(a,s,'333',t,'-100987654321',rev,'wrong');exception when raise_exception then failed:=true;end;
 if not failed then raise exception 'Wrong recipient accepted';end if;
 pilot_order_id:=public.v4_offchain_lock_testnet_pilot(a,s,'333',t,'-100987654321',rev,'recipient');
 if pilot_order_id is null or pilot_order_id<>public.v4_offchain_lock_testnet_pilot(a,s,'333',t,'-100987654321',rev,'recipient') then raise exception 'Not idempotent';end if;
 if not exists(select 1 from public.v4_offchain_orders o where o.id=pilot_order_id and o.state='pilot_locked' and o.recipient_telegram_id='444' and o.price_nano=10000000 and o.buyer_wallet='0:'||repeat('b',64)) then raise exception 'Wrong locked terms';end if;
 if public.v4_offchain_cancel_reservation(a,s,'333',t,pilot_order_id) then raise exception 'Pilot incorrectly cancelled';end if;
 failed:=false;
 begin update public.v4_offchain_channels set state='listed',price_nano=100,payout_wallet='0:'||repeat('a',64) where chat_id='-100987654321';exception when raise_exception then failed:=true;end;
 if not failed then raise exception 'Pilot relisted';end if;
 if has_table_privilege('service_role','public.v4_offchain_testnet_pilot','INSERT') or has_function_privilege('authenticated','public.v4_offchain_lock_testnet_pilot(uuid,uuid,text,timestamptz,text,uuid,text)','EXECUTE') then raise exception 'Public or service enrollment exposed';end if;
 if exists(select 1 from public.v4_offchain_delivery d where d.order_id=pilot_order_id) then raise exception 'False payment admission';end if;
end $$;
rollback;
