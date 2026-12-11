begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
values('-100999000124','222','admincontrol','Admin controls','listed',10000000,'0:'||repeat('a',64));
set local role authenticated;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
do $fn$ begin
 begin perform public.v4_channel_admin_set_restriction('checkout','restrict',0,'Testing restrictions',gen_random_uuid());raise exception 'MFA bypass';exception when insufficient_privilege then null;end;
end $fn$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true);
select public.v4_channel_admin_set_restriction('checkout','restrict',0,'Testing restrictions',gen_random_uuid());
reset role;
set local role service_role;
do $fn$ begin
 if public.v4_offchain_catalog('-100999000124',0)->0->>'reserved' is distinct from 'true' then raise exception 'Checkout not disabled';end if;
 begin
 insert into public.v4_offchain_orders(request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
 values(gen_random_uuid(),'-100999000124','admincontrol','222','333','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000);
 raise exception 'Reservation bypass';
 exception when raise_exception then if sqlerrm<>'Channel reservation restricted' then raise;end if;end;
end $fn$;
reset role;
set local role authenticated;
select public.v4_channel_admin_set_restriction('seller:222','restrict',24,'Testing seller suspension',gen_random_uuid());
reset role;
set local role service_role;
do $fn$ begin if jsonb_array_length(public.v4_offchain_catalog('-100999000124',0))<>0 then raise exception 'Seller visible';end if;end $fn$;
reset role;
set local role authenticated;
select public.v4_channel_admin_set_restriction('seller:222','release',0,'Testing seller release',gen_random_uuid());
select public.v4_channel_admin_set_restriction('channel:-100999000124','restrict',0,'Testing force delist',gen_random_uuid());
reset role;
do $fn$ begin
 if (select state from public.v4_offchain_channels where chat_id='-100999000124')<>'delisted' then raise exception 'Not delisted';end if;
 begin update public.v4_offchain_channels set state='listed' where chat_id='-100999000124';raise exception 'Relist bypass';exception when raise_exception then if sqlerrm<>'Channel listing restricted' then raise;end if;end;
end $fn$;
set local role authenticated;
select public.v4_channel_admin_set_restriction('channel:-100999000124','release',0,'Testing channel release',gen_random_uuid());
select public.v4_channel_admin_set_restriction('all_intake','restrict',0,'Testing emergency controls',gen_random_uuid());
reset role;
do $fn$ begin
 if (select state from public.v4_offchain_channels where chat_id='-100999000124')<>'delisted' then raise exception 'Auto relisted';end if;
 begin update public.v4_offchain_channels set state='listed' where chat_id='-100999000124';raise exception 'Listing pause bypass';exception when raise_exception then if sqlerrm<>'Channel listing restricted' then raise;end if;end;
end $fn$;
set local role authenticated;
select public.v4_channel_admin_set_restriction('all_intake','release',0,'Testing emergency release',gen_random_uuid());
reset role;
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('10000000-0000-4000-8000-000000000003',gen_random_uuid(),'-100999000124','admincontrol','222','333','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000);
set local role authenticated;
select public.v4_channel_admin_request_review('10000000-0000-4000-8000-000000000003','recheck','Testing recheck request',gen_random_uuid());
do $fn$ begin
 if jsonb_array_length(public.v4_channel_admin_review_snapshot('10000000-0000-4000-8000-000000000003'))<>1 then raise exception 'Review not logged';end if;
 begin perform public.v4_channel_admin_request_review('10000000-0000-4000-8000-000000000003','refund_review','Testing denied request',gen_random_uuid());raise exception 'Unfunded refund request';exception when raise_exception then if sqlerrm<>'Order is not an open funded delivery' then raise;end if;end;
end $fn$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000004',true);
do $fn$ begin
 begin perform public.v4_channel_admin_control_snapshot();raise exception 'Admin read bypass';exception when insufficient_privilege then null;end;
 begin perform public.v4_channel_admin_set_restriction('checkout','restrict',0,'Testing wrong user',gen_random_uuid());raise exception 'Admin write bypass';exception when insufficient_privilege then null;end;
end $fn$;
reset role;
do $fn$ begin
 if (select state from public.v4_offchain_orders where id='10000000-0000-4000-8000-000000000003')<>'reserved' then raise exception 'Review changed financial state';end if;
 if has_table_privilege('service_role','v4_channel_admin_private.restrictions','UPDATE') or has_function_privilege('anon','public.v4_channel_admin_set_restriction(text,text,integer,text,uuid)','EXECUTE') then raise exception 'Excessive grants';end if;
end $fn$;
rollback;
