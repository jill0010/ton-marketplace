-- Synthetic-only integrated wallet/account/channel tests. No real proof or listing admission.
begin;
insert into auth.sessions(id,user_id,not_after) values
 ('f6000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000611',clock_timestamp()+interval '1 hour'),
 ('f6000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000612',clock_timestamp()+interval '1 hour'),
 ('f6000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000000611',clock_timestamp()+interval '1 hour'),
 ('f6000000-0000-4000-8000-000000000014','10000000-0000-4000-8000-000000000612',clock_timestamp()+interval '1 hour');
do $acl$ declare f text;r text;begin
 foreach f in array array['public.v4_offchain_link_account(uuid,uuid,text,timestamptz,text)','public.v4_offchain_wallet_assets(uuid,uuid,text,timestamptz,text)','public.v4_offchain_save_linked(uuid,uuid,text,timestamptz,jsonb,text)','public.v4_offchain_save(uuid,uuid,text,timestamptz,jsonb,text)','public.v4_offchain_delist(uuid,uuid,text,timestamptz,text)','v4_channel_admin_private.r5_business_account_profile(uuid,uuid,text,timestamptz)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'wallet business ACL % %',r,f;end if;
  end loop;
 end loop;
 if has_any_column_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') or has_any_column_privilege('service_role','public.v4_telegram_login_challenges','SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'direct identity permissions reopened';end if;
 if not exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid='v4_channel_admin_private.r5_business_account_profile(uuid,uuid,text,timestamptz)'::regprocedure and p.prosecdef and p.proconfig @> array['search_path=""'] and r.rolname='r5_native_owner' and not(r.rolcanlogin or r.rolsuper or r.rolbypassrls)) then raise exception 'unsafe account profile owner';end if;
end $acl$;
set local role service_role;
do $test$
declare a uuid:='10000000-0000-4000-8000-000000000611'; b uuid:='10000000-0000-4000-8000-000000000612';
 sa uuid:='f6000000-0000-4000-8000-000000000011'; sb uuid:='f6000000-0000-4000-8000-000000000012'; sa2 uuid:='f6000000-0000-4000-8000-000000000013'; sb2 uuid:='f6000000-0000-4000-8000-000000000014';
 w uuid:=gen_random_uuid(); w2 uuid:=gen_random_uuid(); va timestamptz;vb timestamptz;vc timestamptz;vd timestamptz;
 ia text:='999006101'; ib text:='999006102'; ic text:='999006103';
 ca text:='-100999006101'; cg text:='-100999006103'; wa text:='0:'||repeat('8',64); wb text:='0:'||repeat('9',64); st text; j jsonb; rows jsonb; before_orders bigint;before_delivery bigint;
begin
 insert into private.wallet_identities(id,network,raw_address) values(w,'-239',wa),(w2,'-239',wb);
 insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_expires_at) values(a,w,clock_timestamp()+interval '1 hour'),(b,w2,clock_timestamp()+interval '1 hour');
 select count(*) into before_orders from public.v4_offchain_orders;
 select count(*) into before_delivery from public.v4_offchain_delivery;
 st:=repeat('A',43);
 if not public.r5_oauth_start(a,sa,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,st)) or not public.r5_oauth_finish_profile(a,sa,st,ia,'r5-wallet-a','r5walleta','Wallet A',null) then raise exception 'wallet A OAuth';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 st:=repeat('D',43);
 if not public.r5_oauth_start(b,sb,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,st)) or not public.r5_oauth_finish_profile(b,sb,st,ib,'r5-wallet-b','r5walletb','Wallet B',null) then raise exception 'wallet B OAuth';end if;
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 if public.v4_offchain_link_account(a,sa,ia,va,wa) is distinct from true then raise exception 'account link failed';end if;
 if not exists(select 1 from private.v4_offchain_wallet_accounts x where x.telegram_id=ia and x.wallet_identity_id=w and x.username='r5walleta' and x.display_name='Wallet A' and x.last_verified_at=va) then raise exception 'exact account profile mismatch';end if;
 rows:=jsonb_build_array(jsonb_build_object('chat_id',ca,'username','r5walletchan','title','Fixture','chat_type','channel'));
 j:=public.v4_offchain_save_linked(a,sa,ia,va,rows,wa);
 if jsonb_array_length(j)<>1 or j->0->>'chat_type'<>'channel' or j->0->>'state'<>'draft' then raise exception 'linked channel draft failed';end if;
 begin perform public.v4_offchain_save_linked(b,sb,ib,vb,rows,wb);raise exception 'foreign seller replacement accepted';exception when raise_exception then if sqlerrm<>'Channel belongs to another recorded seller' then raise;end if;end;
 if exists(select 1 from private.v4_offchain_wallet_accounts where telegram_id=ib) then raise exception 'failed linked save retained association';end if;
 begin perform public.v4_offchain_delist(b,sb,ib,vb,ca);raise exception 'foreign delist admitted';exception when raise_exception then if sqlerrm<>'Asset not found' then raise;end if;end;
 j:=public.v4_offchain_delist(a,sa,ia,va,ca);
 if j->0->>'state'<>'delisted' then raise exception 'own delist failed';end if;
 -- Existing recorded payout remains protected on both direct and linked save.
 update public.v4_offchain_channels set price_nano=123,payout_wallet=wa where chat_id=ca;
 begin perform public.v4_offchain_save_linked(a,sa,ia,va,rows,wa);raise exception 'linked draft payout bypass';exception when raise_exception then if sqlerrm<>'OFFCHAIN_EXISTING_LISTING_DRAFT' then raise;end if;end;
 begin perform public.v4_offchain_save(a,sa,ia,va,rows,wa);raise exception 'direct draft payout bypass';exception when raise_exception then if sqlerrm<>'OFFCHAIN_EXISTING_LISTING_DRAFT' then raise;end if;end;
 update public.v4_offchain_channels set payout_wallet=wb where chat_id=ca;
 begin perform public.v4_offchain_save_linked(a,sa,ia,va,rows,wa);raise exception 'linked payout replacement bypass';exception when raise_exception then if sqlerrm<>'OFFCHAIN_EXISTING_PAYOUT_MISMATCH' then raise;end if;end;
 begin perform public.v4_offchain_save(a,sa,ia,va,rows,wa);raise exception 'direct payout replacement bypass';exception when raise_exception then if sqlerrm<>'OFFCHAIN_EXISTING_PAYOUT_MISMATCH' then raise;end if;end;
 if not exists(select 1 from public.v4_offchain_channels where chat_id=ca and payout_wallet=wb and price_nano=123 and title='Fixture' and state='delisted') then raise exception 'rejected mutation changed row';end if;
 update public.v4_offchain_channels set payout_wallet=wa where chat_id=ca;
 begin perform public.v4_offchain_wallet_assets(a,sb,ia,va,wa);raise exception 'foreign native session admitted';exception when insufficient_privilege then if sqlerrm<>'Telegram identity changed' then raise;end if;end;
 begin perform public.v4_offchain_link_account(a,sa,ia,va-interval '1 microsecond',wa);raise exception 'stale link admitted';exception when insufficient_privilege then if sqlerrm<>'Telegram identity changed' then raise;end if;end;
 begin perform public.v4_offchain_save(a,sa,ia,va-interval '1 microsecond',rows,wa);raise exception 'stale direct save admitted';exception when insufficient_privilege then if sqlerrm<>'Telegram identity changed' then raise;end if;end;
 if not public.r5_oauth_logout(a,sa,ia,va) then raise exception 'wallet fixture logout';end if;
 begin perform public.v4_offchain_delist(a,sa,ia,va,ca);raise exception 'logged-out delist admitted';exception when insufficient_privilege then if sqlerrm<>'Telegram identity changed' then raise;end if;end;
 -- A second explicit synthetic OAuth on a fresh native session. Preserve the
 -- durable wallet association without treating it as proof of asset ownership.
 st:=repeat('E',43);
 if not public.r5_oauth_start(a,sa2,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa2,st)) or not public.r5_oauth_finish_profile(a,sa2,st,ic,'r5-wallet-c','r5walletc','Wallet C',null) then raise exception 'second account OAuth';end if;
 select verified_at into strict vc from public.r5_lookup_live_identity(a,sa2);
 if not public.v4_offchain_link_account(a,sa2,ic,vc,wa) then raise exception 'second link failed';end if;
 j:=public.v4_offchain_save_linked(a,sa2,ic,vc,jsonb_build_array(jsonb_build_object('chat_id',cg,'username','r5walletgroup','title','Group fixture','chat_type','supergroup')),wa);
 if jsonb_array_length(j)<>1 or j->0->>'chat_type'<>'supergroup' or j->0->>'state'<>'draft' then raise exception 'group draft failed';end if;
 j:=public.v4_offchain_wallet_assets(a,sa2,ic,vc,wa);
 if jsonb_array_length(j->'accounts')<>2 or jsonb_array_length(j->'assets')<>2 or not exists(select 1 from jsonb_array_elements(j->'assets') x where x->>'chat_id'=cg and x->>'chat_type'='supergroup') or not exists(select 1 from jsonb_array_elements(j->'assets') x where x->>'chat_id'=ca and x->>'telegram_id'=ia) then raise exception 'wallet aggregation failed';end if;
 update public.v4_offchain_channels set payout_wallet=wb where chat_id=ca;
 j:=public.v4_offchain_wallet_assets(a,sa2,ic,vc,wa);
 if jsonb_array_length(j->'assets')<>1 or j->'assets'->0->>'chat_id'<>cg then raise exception 'foreign payout asset leak';end if;
 j:=public.v4_offchain_wallet_assets(b,sb,ib,vb,wb);
 if jsonb_array_length(j->'accounts')<>0 or jsonb_array_length(j->'assets')<>0 then raise exception 'cross-wallet leak';end if;
 if not public.r5_oauth_logout(b,sb,ib,vb) then raise exception 'second fixture logout';end if;
 st:=repeat('F',43);
 if not public.r5_oauth_start(b,sb2,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb2,st)) or not public.r5_oauth_finish_profile(b,sb2,st,ia,'r5-wallet-a','r5walleta','Wallet A',null) then raise exception 'rebind fixture OAuth';end if;
 select verified_at into strict vd from public.r5_lookup_live_identity(b,sb2);
 if public.v4_offchain_link_account(b,sb2,ia,vd,wb) is distinct from false then raise exception 'rebind bypass';end if;
 if not exists(select 1 from private.v4_offchain_wallet_accounts where telegram_id=ia and wallet_identity_id=w and last_verified_at=va) then raise exception 'rejected rebind changed association';end if;
 begin perform public.v4_offchain_wallet_assets(a,sa2,ic,vc,wb);raise exception 'wallet mismatch bypass';exception when raise_exception then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 update private.wallet_identity_sessions set proof_expires_at=clock_timestamp()-interval '1 second' where auth_user_id=a;
 begin perform public.v4_offchain_wallet_assets(a,sa2,ic,vc,wa);raise exception 'wallet proof expiry bypass';exception when raise_exception then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 if not v4_channel_admin_private.r5_business_identity_live(a,sa2,ic,vc) then raise exception 'native pre-expiry not live';end if;
 perform set_config('r5.wallet_fixture_revision',vc::text,true);
 if public.v4_offchain_group_trade_enabled() or public.v4_offchain_native_import_enabled() then raise exception 'default-off gate changed';end if;
 if (select count(*) from public.v4_offchain_orders)<>before_orders or (select count(*) from public.v4_offchain_delivery)<>before_delivery then raise exception 'wallet operations changed orders or delivery';end if;
end $test$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f6000000-0000-4000-8000-000000000013';
set local role service_role;
do $expiry$ begin
 if v4_channel_admin_private.r5_business_identity_live('10000000-0000-4000-8000-000000000611','f6000000-0000-4000-8000-000000000013','999006103',current_setting('r5.wallet_fixture_revision')::timestamptz) is distinct from false then raise exception 'native expiry helper accepted';end if;
 begin perform public.v4_offchain_delist('10000000-0000-4000-8000-000000000611','f6000000-0000-4000-8000-000000000013','999006103',current_setting('r5.wallet_fixture_revision')::timestamptz,'-100999006103');raise exception 'native expired delist admitted';exception when insufficient_privilege then if sqlerrm<>'Telegram identity changed' then raise;end if;end;
end $expiry$;
reset role;
rollback;
select 'PASS actual wallet association/assets, native group/channel draft save, linked/direct payout protection, own/foreign delist, rebind and wallet/native expiry denial; rollback';
