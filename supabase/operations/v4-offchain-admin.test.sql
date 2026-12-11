begin;
-- Assert real authenticated role, not merely an owner-side predicate.
do $$
begin
 if has_function_privilege('anon','public.v4_channel_admin_snapshot(text,text,text,integer)','EXECUTE') or
 has_function_privilege('service_role','public.v4_channel_admin_add_note(uuid,uuid,text)','EXECUTE') or
 has_table_privilege('authenticated','v4_channel_admin_private.notes','INSERT') or
 has_table_privilege('authenticated','public.v4_offchain_testnet_payment_intents','SELECT') then raise exception 'Unsafe grants';end if;
end $$;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100999000123','222','adminfixture','Admin fixture');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('10000000-0000-4000-8000-000000000001',gen_random_uuid(),'-100999000123','adminfixture','222','333','0:'||repeat('b',64),'0:'||repeat('a',64),'buyer',10000000);
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$ begin
 begin perform public.v4_channel_admin_snapshot('orders','all','',0);raise exception 'Read bypass';exception when insufficient_privilege then null;end;
 begin perform public.v4_channel_admin_add_note('10000000-0000-4000-8000-000000000001',gen_random_uuid(),'Unauthorized');raise exception 'Write bypass';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
do $$
declare oid uuid:='10000000-0000-4000-8000-000000000001';rid uuid:=gen_random_uuid();j jsonb;
begin
 j:=public.v4_channel_admin_snapshot('orders','all','adminfixture',0);
 if jsonb_array_length(j->'items')<>1 or j->'items'->0->>'state'<>'reserved' then raise exception 'Order projection failed';end if;
 if jsonb_array_length(public.v4_channel_admin_snapshot('orders','exceptions','adminfixture',0)->'items')<>0 then raise exception 'Unfunded order classified as anomaly';end if;
 if jsonb_array_length(public.v4_channel_admin_snapshot('channels','draft','adminfixture',0)->'items')<>1 then raise exception 'Channel projection failed';end if;
 if not public.v4_channel_admin_add_note(oid,rid,'Review test') or not public.v4_channel_admin_add_note(oid,rid,'Review test') then raise exception 'Note failed';end if;
 if jsonb_array_length(public.v4_channel_admin_notes(oid))<>1 then raise exception 'Duplicate note';end if;
 begin perform public.v4_channel_admin_add_note(oid,rid,'Conflicting test');raise exception 'Conflict accepted';exception when raise_exception then if sqlerrm<>'Request conflict' then raise;end if;end;
end $$;
reset role;
do $$ begin if (select state from public.v4_offchain_orders where id='10000000-0000-4000-8000-000000000001')<>'reserved' then raise exception 'Order mutated';end if;end $$;
rollback;
