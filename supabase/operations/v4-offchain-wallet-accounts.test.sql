begin;
set local role service_role;
do $test$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); s2 uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); w2 uuid:=gen_random_uuid();
 t timestamptz:=clock_timestamp(); j jsonb; wa text:='0:'||repeat('a',64); wb text:='0:'||repeat('b',64);
begin
 insert into private.wallet_identities values(w,'-239',wa),(w2,'-239',wb);
 insert into private.wallet_identity_sessions values(a,w,t+interval '1 hour'),(b,w2,t+interval '1 hour');
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at)
 values(s,a,'987650000001','fixture-a','fixturea',t,t+interval '1 hour'),(s2,b,'987650000002','fixture-b','fixtureb',t,t+interval '1 hour');
 if not public.v4_offchain_link_account(a,s,'987650000001',t,wa) then raise exception 'link failed'; end if;
 j:=public.v4_offchain_save_linked(a,s,'987650000001',t,'[{"chat_id":"-987650000001","username":"fixturechan","title":"Fixture"}]',wa);
 if jsonb_array_length(j)<>1 then raise exception 'save failed'; end if;
 -- A prior listing may carry a recorded payout address even after delisting.
 update public.v4_offchain_channels set state='delisted',price_nano=123,payout_wallet=wa where chat_id='-987650000001';
 begin
  perform public.v4_offchain_save_linked(a,s,'987650000001',t,'[{"chat_id":"-987650000001","username":"fixturechan","title":"Changed"}]',wa);
  raise exception 'existing payout draft bypass';
 exception when others then if sqlerrm<>'OFFCHAIN_EXISTING_LISTING_DRAFT' then raise;end if;end;
 update public.v4_offchain_channels set payout_wallet=wb where chat_id='-987650000001';
 begin
  perform public.v4_offchain_save_linked(a,s,'987650000001',t,'[{"chat_id":"-987650000001","username":"fixturechan","title":"Changed","price_nano":"200"}]',wa);
  raise exception 'payout replacement bypass';
 exception when others then if sqlerrm<>'OFFCHAIN_EXISTING_PAYOUT_MISMATCH' then raise;end if;end;
 if not exists(select 1 from public.v4_offchain_channels where chat_id='-987650000001' and payout_wallet=wb and price_nano=123 and title='Fixture' and state='delisted') then raise exception 'rejected mutation changed row';end if;
 update public.v4_offchain_channels set payout_wallet=wa where chat_id='-987650000001';
 update public.v4_telegram_identities set telegram_id='987650000003',username='fixturec',verified_at=t+interval '1 second' where session_id=s;
 if not public.v4_offchain_link_account(a,s,'987650000003',t+interval '1 second',wa) then raise exception 'second link failed';end if;
 j:=public.v4_offchain_wallet_assets(a,s,'987650000003',t+interval '1 second',wa);
 if jsonb_array_length(j->'accounts')<>2 or jsonb_array_length(j->'assets')<>1 or j->'assets'->0->>'telegram_id'<>'987650000001' then raise exception 'aggregation failed';end if;
 update public.v4_offchain_channels set payout_wallet=wb where chat_id='-987650000001';
 j:=public.v4_offchain_wallet_assets(a,s,'987650000003',t+interval '1 second',wa);
 if jsonb_array_length(j->'assets')<>0 then raise exception 'foreign payout asset leak';end if;
 if (select payout_wallet from public.v4_offchain_channels where chat_id='-987650000001')<>wb then raise exception 'payout changed';end if;
 j:=public.v4_offchain_wallet_assets(b,s2,'987650000002',t,wb);
 if jsonb_array_length(j->'accounts')<>0 or jsonb_array_length(j->'assets')<>0 then raise exception 'cross-wallet leak';end if;
 update public.v4_telegram_identities set telegram_id='987650000001' where session_id=s2;
 if public.v4_offchain_link_account(b,s2,'987650000001',t,wb) then raise exception 'rebind bypass';end if;
 begin perform public.v4_offchain_wallet_assets(a,s,'987650000001',t,wa);raise exception 'stale identity bypass';
 exception when others then if sqlerrm<>'Telegram identity changed' then raise;end if;end;
 begin perform public.v4_offchain_wallet_assets(a,s,'987650000003',t+interval '1 second',wb);raise exception 'wallet mismatch bypass';
 exception when others then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 update private.wallet_identity_sessions set proof_expires_at=t-interval '1 second' where auth_user_id=a;
 begin perform public.v4_offchain_wallet_assets(a,s,'987650000003',t+interval '1 second',wa);raise exception 'expiry bypass';
 exception when others then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 if has_table_privilege('authenticated','private.v4_offchain_wallet_accounts','SELECT') or has_function_privilege('anon','public.v4_offchain_wallet_assets(uuid,uuid,text,timestamptz,text)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_link_account(uuid,uuid,text,timestamptz,text)','EXECUTE') then raise exception 'public privilege';end if;
end
$test$;
rollback;
