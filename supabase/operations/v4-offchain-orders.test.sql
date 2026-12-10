begin;
set local role service_role;
do $$
declare r jsonb; a uuid:=gen_random_uuid(); v uuid; 
begin
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet) values('-9876543210199','9876543210199','fixturechannel','Fixture','listed',100,'0:'||repeat('a',64)) returning revision into v;
 r:=public.v4_offchain_catalog('-9876543210199',0);
 if jsonb_array_length(r)<>1 or r->0?'payout_wallet' or r->0?'seller_telegram_id' or r->0->>'price_nano'<>'100' then raise exception 'Catalog projection';end if;
 insert into public.v4_offchain_orders(request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano) values(a,'-9876543210199','fixturechannel','9876543210199','9876543210200','0:'||repeat('b',64),'0:'||repeat('a',64),'recipient',100);
 r:=public.v4_offchain_catalog('-9876543210199',0);
 if (r->0->>'reserved')::boolean is distinct from true then raise exception 'Reservation hidden';end if;
 update public.v4_offchain_channels set price_nano=101 where chat_id='-9876543210199';
 if not exists(select 1 from public.v4_offchain_orders where request_id=a and state='invalidated') then raise exception 'Price change must invalidate';end if;
 update public.v4_offchain_channels set checked_at=now()-interval '4 minutes' where chat_id='-9876543210199';
 if jsonb_array_length(public.v4_offchain_catalog('-9876543210199',0))<>0 then raise exception 'Stale listing exposed';end if;
 if jsonb_array_length(public.v4_offchain_order_snapshot('9876543210201'))<>0 then raise exception 'Order leak';end if;
 if has_table_privilege('anon','public.v4_offchain_orders','SELECT') or has_function_privilege('authenticated','public.v4_offchain_reserve(uuid,uuid,text,timestamptz,text,uuid,text,text,text,uuid)','EXECUTE') then raise exception 'Public privileges';end if;
end $$;
rollback;
