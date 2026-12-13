begin;
insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,expires_at) values('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','123','synthetic',now()+interval '1 hour');
insert into public.v4_nft_auctions(id,network_global_id,auction_address,auction_id,nft_address,seller_wallet,asset_type,title,opening_nano,minimum_step_nano,state,observed_at,evidence_hash,public_visible) values ('10000000-0000-0000-0000-000000000001',-239,'0:'||repeat('1',64),'1','0:'||repeat('2',64),'0:'||repeat('3',64),'username','synthetic','1000000000','10000000','waiting_bid',floor(extract(epoch from now()))::bigint,repeat('a',64),true);
do $$
declare a uuid:='10000000-0000-0000-0000-000000000001'; w text:='0:'||repeat('4',64); actor uuid:='20000000-0000-0000-0000-000000000002'; s uuid:='20000000-0000-0000-0000-000000000001';t bigint:=floor(extract(epoch from clock_timestamp()))::bigint;
begin
 perform public.v4_auction_set_subscription(w,a,true);
 perform public.v4_auction_alert_preference(w,actor,s,true);
 update public.v4_auction_alert_preferences set consent_at=to_timestamp(t-1) where wallet=w;
 update public.v4_auction_subscriptions set created_at=to_timestamp(t-1) where wallet=w;
 update public.v4_nft_auctions set state='active',started_at=t-10,ends_at=t+1800,highest_nano='1000000000',observed_at=t where id=a;
 insert into public.v4_nft_auction_bids(auction_ref,bid_id,payer_wallet,principal_nano,state,accepted_at,evidence_hash) values(a,'1','0:'||repeat('5',64),'1000000000','leading',t,repeat('b',64));
 if public.v4_auction_queue_customer_alerts()<>2 then raise exception 'queue failed';end if;
 if public.v4_auction_queue_customer_alerts()<>0 then raise exception 'dedup failed';end if;
 perform public.v4_auction_alert_preference(w,actor,s,false);
 if public.v4_auction_claim_customer_alert() is not null then raise exception 'revoked consent sent';end if;
 if exists(select 1 from public.v4_auction_alert_outbox where status<>'suppressed') then raise exception 'not suppressed';end if;
end $$;
reset role;
do $$ begin if has_table_privilege('authenticated','public.v4_auction_alert_preferences','SELECT') or has_function_privilege('anon','public.v4_auction_claim_customer_alert()','EXECUTE') then raise exception 'access leaked';end if;end $$;
rollback;
