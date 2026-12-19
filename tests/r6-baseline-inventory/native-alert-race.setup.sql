-- Synthetic rollback transaction only. The default gate is closed before
-- and after the owner temporarily enables the isolated fixture policy.
begin;
do $guard$ begin
 if current_database()<>'r6_d_native_alert_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 if public.v4_offchain_native_import_enabled() then raise exception 'D fixture gate open';end if;
end $guard$;
insert into auth.sessions(id,user_id,not_after) values
 ('fb000000-0000-4000-8000-000000000011','fb000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour'),
 ('fb000000-0000-4000-8000-000000000012','fb000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 hour'),
 ('fb000000-0000-4000-8000-000000000013','fb000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour');
set local role service_role;
do $setup$ declare
 a uuid:='fb000000-0000-4000-8000-000000000021';b uuid:='fb000000-0000-4000-8000-000000000022';
 sa uuid:='fb000000-0000-4000-8000-000000000011';sb uuid:='fb000000-0000-4000-8000-000000000012';
 va timestamptz;vb timestamptz;w uuid:=gen_random_uuid();w2 uuid:=gen_random_uuid();
 wa text:='0:'||repeat('c',64);wb text:='0:'||repeat('d',64);
begin
 insert into private.wallet_identities(id,network,raw_address) values(w,'-239',wa),(w2,'-239',wb);
 insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_expires_at) values(a,w,clock_timestamp()+interval '1 hour'),(b,w2,clock_timestamp()+interval '1 hour');
 if not public.r5_oauth_start(a,sa,repeat('D',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,repeat('D',43))) or not public.r5_oauth_finish_profile(a,sa,repeat('D',43),'999011101','r6-native-a','r6nativea',null,null) then raise exception 'native A login';end if;
 if not public.r5_oauth_start(b,sb,repeat('E',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,repeat('E',43))) or not public.r5_oauth_finish_profile(b,sb,repeat('E',43),'999011102','r6-native-b','r6nativeb',null,null) then raise exception 'native B login';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 if not public.v4_offchain_link_account(a,sa,'999011101',va,wa) then raise exception 'native account link failed';end if;
 if public.v4_offchain_native_import_allowed('999011101') or public.v4_offchain_native_import('999011101','-100999011101','channel','r6nativechan','Closed') is distinct from 'not_linked' then raise exception 'closed native gate bypass';end if;
end $setup$;
reset role;
update private.v4_offchain_native_import_policy set enabled=true where singleton;
-- 199 existing synthetic draft rows for the exact seller. Only the actual
-- native import RPC may create the 200th row during the race.
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,chat_type,state)
select '-100999013'||lpad(n::text,3,'0'),'999011101','r6quota'||n,'Synthetic quota fixture','channel','draft' from generate_series(1,199) n;
commit;
-- Actual SQL functions, synthetic rows only; no worker or Telegram network.
begin;
do $guard$ begin
 if current_database()<>'r6_d_native_alert_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
insert into auth.sessions(id,user_id,not_after) values
 ('fc000000-0000-4000-8000-000000000011','fc000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour'),
 ('fc000000-0000-4000-8000-000000000012','fc000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 hour');
set local role service_role;
do $test$ declare
 a uuid:='fc000000-0000-4000-8000-000000000021';b uuid:='fc000000-0000-4000-8000-000000000022';
 sa uuid:='fc000000-0000-4000-8000-000000000011';sb uuid:='fc000000-0000-4000-8000-000000000012';ia text:='999012101';ib text:='999012102';va timestamptz;vb timestamptz;
 w uuid:=gen_random_uuid();w2 uuid:=gen_random_uuid();wa text:='0:'||repeat('e',64);wb text:='0:'||repeat('f',64);
 auction uuid:='fc000000-0000-4000-8000-000000000101';auction2 uuid:='fc000000-0000-4000-8000-000000000102';t bigint;row jsonb;v_lease uuid;v_key text;ct timestamptz;old_gen uuid;old_created timestamptz;new_gen uuid;new_created timestamptz;
begin
 insert into private.wallet_identities(id,network,raw_address) values(w,'-239',wa),(w2,'-239',wb);
 insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_expires_at) values(a,w,clock_timestamp()+interval '1 hour'),(b,w2,clock_timestamp()+interval '1 hour');
 if not public.r5_oauth_start(a,sa,repeat('G',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,repeat('G',43))) or not public.r5_oauth_finish_profile(a,sa,repeat('G',43),ia,'r6-alert-a','r6alerta',null,null) then raise exception 'alert A OAuth';end if;
 if not public.r5_oauth_start(b,sb,repeat('H',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,repeat('H',43))) or not public.r5_oauth_finish_profile(b,sb,repeat('H',43),ib,'r6-alert-b','r6alertb',null,null) then raise exception 'alert B OAuth';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 begin perform public.v4_auction_alert_preference(wa,a,sa,true);raise exception 'legacy preference accepted';exception when insufficient_privilege then null;end;
 begin perform public.v4_auction_alert_preference(wa,a,sa,ia,va-interval '1 microsecond',true);raise exception 'stale preference accepted';exception when insufficient_privilege then null;end;
 begin perform public.v4_auction_alert_preference(wa,b,sb,ib,vb,true);raise exception 'foreign wallet preference accepted';exception when insufficient_privilege then null;end;
 begin perform public.v4_auction_alert_preference(wa,a,sb,ia,va,true);raise exception 'foreign session preference accepted';exception when insufficient_privilege then null;end;
 if not public.v4_auction_alert_preference(wa,a,sa,ia,va,true) or not public.v4_auction_alert_preference(wb,b,sb,ib,vb,true) then raise exception 'exact preference failed';end if;
 select consent_at into strict ct from public.v4_auction_alert_preferences where wallet=wa and identity_revision=va;
 if not public.v4_auction_alert_preference(wa,a,sa,ia,va,true) or not exists(select 1 from public.v4_auction_alert_preferences where wallet=wa and consent_at=ct) then raise exception 'consent retry changed generation';end if;
 begin update public.v4_auction_alert_preferences set identity_revision=clock_timestamp() where wallet=wa;raise exception 'direct preference write accepted';exception when insufficient_privilege then null;end;
 begin insert into public.v4_auction_alert_outbox(event_key,auction_ref,wallet,actor,session_id,telegram_id,consent_at,kind,title,amount_nano) values('forbidden',auction,wa,a,sa,ia,ct,'sold','Synthetic','1');raise exception 'direct outbox write accepted';exception when insufficient_privilege then null;end;
 t:=floor(extract(epoch from clock_timestamp()))::bigint;
 insert into public.v4_nft_auctions(id,network_global_id,auction_address,auction_id,nft_address,seller_wallet,asset_type,title,opening_nano,minimum_step_nano,state,observed_at,evidence_hash,public_visible)
 values(auction,-239,'0:'||repeat('1',64),'901','0:'||repeat('2',64),'0:'||repeat('3',64),'username','Synthetic alert one','1000000000','10000000','waiting_bid',t,repeat('a',64),true),
 (auction2,-239,'0:'||repeat('6',64),'902','0:'||repeat('7',64),'0:'||repeat('3',64),'gift','Synthetic alert two','1000000000','10000000','waiting_bid',t,repeat('a',64),true);
 if not public.v4_auction_set_subscription(wa,auction,true) or not public.v4_auction_set_subscription(wb,auction2,true) then raise exception 'subscription fixture failed';end if;
 -- Projection timestamps are whole seconds; wait for a later synthetic observation.
 perform pg_sleep(1.1);
 t:=floor(extract(epoch from clock_timestamp()))::bigint;
 update public.v4_nft_auctions set state='active',started_at=t-10,ends_at=t+1800,highest_nano='1000000000',observed_at=t where id in(auction,auction2);
 insert into public.v4_nft_auction_bids(auction_ref,bid_id,payer_wallet,principal_nano,state,accepted_at,evidence_hash)
 values(auction,'1','0:'||repeat('5',64),'1000000000','leading',t,repeat('b',64)),(auction2,'1','0:'||repeat('5',64),'1000000000','leading',t,repeat('b',64));
 if public.v4_auction_queue_customer_alerts()<>4 or public.v4_auction_queue_customer_alerts()<>0 then raise exception 'alert queue or dedup failed';end if;
 if (select count(*) from public.v4_auction_alert_outbox o join public.v4_auction_alert_preferences p using(wallet) join public.v4_auction_subscriptions s on s.wallet=o.wallet and s.auction_ref=o.auction_ref where o.identity_revision=p.identity_revision and o.consent_at=p.consent_at and o.subscription_created_at=s.created_at and o.subscription_generation=s.subscription_generation and o.auction_ref in(auction,auction2))<>4 then raise exception 'alert exact binding mismatch';end if;
end $test$;
reset role;
-- Actual owner execution, not just catalog ACL assertions. Existing rows
-- are visible so a rejected update cannot pass by matching zero rows.
set local role r6_alert_owner;
do $deny$ begin
 if not exists(select 1 from private.wallet_identity_sessions where auth_user_id='fc000000-0000-4000-8000-000000000021') or not exists(select 1 from public.v4_auction_subscriptions where auction_ref='fc000000-0000-4000-8000-000000000101') or not exists(select 1 from public.v4_nft_auctions where id='fc000000-0000-4000-8000-000000000101') then raise exception 'D owner positive read missing';end if;
 perform 1 from private.wallet_identity_sessions where auth_user_id='fc000000-0000-4000-8000-000000000021' for share;
 perform 1 from public.v4_auction_subscriptions where auction_ref='fc000000-0000-4000-8000-000000000101' for share;
 perform 1 from public.v4_nft_auctions where id='fc000000-0000-4000-8000-000000000101' for share;
 begin update private.wallet_identity_sessions set proof_expires_at=clock_timestamp()+interval '2 hours' where auth_user_id='fc000000-0000-4000-8000-000000000021';raise exception 'D owner wallet write accepted';exception when insufficient_privilege then null;end;
 begin update public.v4_auction_subscriptions set created_at=clock_timestamp() where auction_ref='fc000000-0000-4000-8000-000000000101';raise exception 'D owner subscription write accepted';exception when insufficient_privilege then null;end;
 begin update public.v4_nft_auctions set observed_at=observed_at+1 where id='fc000000-0000-4000-8000-000000000101';raise exception 'D owner projection write accepted';exception when insufficient_privilege then null;end;
 begin delete from public.v4_auction_subscriptions where auction_ref='fc000000-0000-4000-8000-000000000101';raise exception 'D owner subscription delete accepted';exception when insufficient_privilege then null;end;
 begin perform 1 from public.v4_telegram_identities;raise exception 'D owner identity read accepted';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
commit;
select 'PASS R6 D restricted owner actual wallet/subscription/projection lock-only reads and five prohibited operations denied';
