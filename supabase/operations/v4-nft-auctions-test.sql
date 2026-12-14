begin;
set local role service_role;
insert into public.v4_nft_auctions(id,network_global_id,auction_address,auction_id,nft_address,seller_wallet,asset_type,title,opening_nano,minimum_step_nano,state,observed_at,evidence_hash,public_visible) values
 ('10000000-0000-0000-0000-000000000001',-239,'0:'||repeat('1',64),'1','0:'||repeat('2',64),'0:'||repeat('3',64),'username','synthetic','1000000000','10000000','waiting_bid',floor(extract(epoch from now()))::bigint,repeat('a',64),true);
do $$
declare a uuid:='10000000-0000-0000-0000-000000000001'; w text:='0:'||repeat('4',64); actor uuid:='20000000-0000-0000-0000-000000000001'; bad_step integer;
begin
 if public.v4_auction_set_subscription(w,a,true) is distinct from true then raise exception 'subscribe failed';end if;
 perform public.v4_auction_set_subscription(w,a,true);
 if (select count(*) from public.v4_auction_subscriptions where wallet=w)<>1 then raise exception 'duplicate subscription';end if;
 if public.v4_auction_set_subscription(w,a,false) is distinct from false then raise exception 'unsubscribe failed';end if;
 for bad_step in SELECT unnest(array[99,501]) loop
  begin
   perform public.v4_auction_save_business(actor,0,'invalid percent',jsonb_build_object('fee_bps',0,'step_bps',bad_step,'minimum_step_nano','10000000','duration_seconds',604800,'extension_seconds',3600,'drafts_enabled',true));
   raise exception 'out of range step accepted';
  exception when check_violation then null;
  end;
 end loop;
 if public.v4_auction_save_business(actor,0,'test settings',jsonb_build_object('fee_bps',0,'step_bps',500,'minimum_step_nano','10000000','duration_seconds',604800,'extension_seconds',3600,'drafts_enabled',true))<>1 then raise exception 'settings failed';end if;
 if (select step_bps from public.v4_auction_business_settings where id=1)<>500 then raise exception 'step not retained';end if;
 if public.v4_auction_record_operation(actor,a,0,'hold','test hold')<>1 then raise exception 'hold failed';end if;
 if not (select operations_hold from public.v4_nft_auctions where id=a) then raise exception 'hold missing';end if;
 begin perform public.v4_auction_set_subscription(w,a,true);raise exception 'unexpected accepted subscription';exception when others then if sqlerrm<>'auction unavailable' then raise;end if;end;
 perform public.v4_auction_record_operation(actor,a,1,'restore','test restore');
 perform public.v4_auction_save_broadcast(actor,0,'test notices',jsonb_build_object('enabled',true,'listing',true,'started',true,'highest_bid',true,'ending_soon',true,'ended',true,'sold',true));
 if public.v4_auction_queue_notices()<>1 then raise exception 'queue failed';end if;
 if public.v4_auction_queue_notices()<>0 then raise exception 'dedup failed';end if;
 if public.v4_auction_claim_notice() is null then raise exception 'claim failed';end if;
end $$;
do $$
declare w text:='0:'||repeat('4',64); a jsonb:=jsonb_build_object('nft_address','0:'||repeat('5',64),'collection_address','0:'||repeat('6',64),'item_index','1','asset_type','username','title','CI request'); rid uuid;
begin
 rid:=public.v4_auction_submit_listing(w,a,'1000000000','2000000000',1);
 if rid is null or public.v4_auction_submit_listing(w,a,'1000000000','2000000000',1)<>rid then raise exception 'listing idempotence failed';end if;
 if not exists(select 1 from public.v4_auction_listing_requests where id=rid and fee_bps=0 and duration_seconds=604800 and terms_revision=1 and state='awaiting_deployment') then raise exception 'listing terms missing';end if;
 if exists(select 1 from public.v4_nft_auctions where nft_address=a->>'nft_address') then raise exception 'request promoted';end if;
 begin perform public.v4_auction_submit_listing(w,a,'1100000000','2000000000',1);raise exception 'unexpected accepted edit';exception when others then if sqlerrm<>'pending listing must be cancelled first' then raise;end if;end;
 begin perform public.v4_auction_submit_listing(w,a,'1000000000','2000000000',0);raise exception 'unexpected stale terms';exception when others then if sqlerrm<>'auction terms changed' then raise;end if;end;
 if public.v4_auction_cancel_listing('0:'||repeat('7',64),rid) then raise exception 'wrong wallet cancelled';end if;
 if not public.v4_auction_cancel_listing(w,rid) or not public.v4_auction_cancel_listing(w,rid) then raise exception 'cancel failed';end if;
 if public.v4_auction_submit_listing(w,a,'1100000000','2000000000',1)=rid then raise exception 'cancelled request reused';end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('authenticated','public.v4_auction_listing_requests','SELECT') or has_function_privilege('anon','public.v4_auction_submit_listing(text,jsonb,text,text,integer)','EXECUTE') or has_function_privilege('authenticated','public.v4_auction_cancel_listing(text,uuid)','EXECUTE') then raise exception 'listing access leaked';end if;
 if has_table_privilege('authenticated','public.v4_auction_subscriptions','SELECT') or has_table_privilege('anon','public.v4_auction_ownership_history','INSERT') or has_function_privilege('authenticated','public.v4_auction_set_subscription(text,uuid,boolean)','EXECUTE') then raise exception 'public access leaked';end if;
end $$;
rollback;
