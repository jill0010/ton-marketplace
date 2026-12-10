begin;
set local role service_role;
do $$
declare a uuid:=gen_random_uuid();s uuid:=gen_random_uuid();r uuid;v timestamptz:=clock_timestamp();j jsonb; ok boolean;
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,verified_at,expires_at) values(s,a,'9876543210123','fixture',v,v+interval '1 hour');
 j:=public.v4_offchain_save(a,s,'9876543210123',v,'[{"chat_id":"-9876543210123","username":"fixture","title":"Fixture"}]',null);
 if jsonb_array_length(j)<>1 or j->0->>'state'<>'draft' then raise exception 'Draft failed';end if;
 begin
  perform public.v4_offchain_save(a,s,'9876543210123',v,'[{"chat_id":"-9876543210123","username":"fixture","price_nano":"100"}]','0:'||repeat('a',64));
  raise exception 'Wallet bypass';
 exception when others then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 update public.v4_offchain_channels set state='listed',price_nano=100,payout_wallet='0:'||repeat('a',64) where chat_id='-9876543210123' returning revision into r;
 ok:=public.v4_offchain_observe('-9876543210123',r,'username_changed');
 if not ok or (select state from public.v4_offchain_channels where chat_id='-9876543210123')<>'delisted' then raise exception 'Delist failed';end if;
 ok:=public.v4_offchain_observe('-9876543210123',r,'verified');
 if ok then raise exception 'Stale observer changed state';end if;
 if has_table_privilege('anon','public.v4_offchain_channels','SELECT') or has_function_privilege('authenticated','public.v4_offchain_save(uuid,uuid,text,timestamptz,jsonb,text)','EXECUTE') then raise exception 'Public privilege';end if;
end $$;
rollback;
