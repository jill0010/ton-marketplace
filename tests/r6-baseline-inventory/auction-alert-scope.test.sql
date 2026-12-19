-- Actual SQL functions, synthetic rows only; no worker or Telegram network.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
insert into auth.sessions(id,user_id,not_after) values
 ('fc000000-0000-4000-8000-000000000011','fc000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour'),
 ('fc000000-0000-4000-8000-000000000012','fc000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 hour');
set local role service_role;
do $test$ declare
 a uuid:='fc000000-0000-4000-8000-000000000021';b uuid:='fc000000-0000-4000-8000-000000000022';
 sa uuid:='fc000000-0000-4000-8000-000000000011';sb uuid:='fc000000-0000-4000-8000-000000000012';ia text:='999012101';ib text:='999012102';va timestamptz;vb timestamptz;
 w uuid:=gen_random_uuid();w2 uuid:=gen_random_uuid();wa text:='0:'||repeat('d',64);wb text:='0:'||repeat('e',64);
 auction uuid:='fc000000-0000-4000-8000-000000000101';auction2 uuid:='fc000000-0000-4000-8000-000000000102';t bigint;row jsonb;v_lease uuid;v_key text;ct timestamptz;old_gen uuid;old_created timestamptz;new_gen uuid;new_created timestamptz;projection jsonb;permit jsonb;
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
 projection:=public.v4_auction_alert_status(wa,a,sa,ia,va);
 if projection is distinct from '{"telegram_verified":true,"enabled":true,"can_disable":true,"delivery_enabled":false}'::jsonb or public.v4_auction_alert_status(wa,a,sa,ia,va-interval '1 microsecond') is not null or public.v4_auction_alert_status(wa,b,sb,ib,vb) is not null then raise exception 'exact alert status projection failed';end if;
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
 -- Revoke second customer's native session before any claim.
 if not public.r5_oauth_logout(b,sb,ib,vb) then raise exception 'alert B logout failed';end if;
 row:=public.v4_auction_claim_customer_alert();v_lease:=(row->>'lease')::uuid;v_key:=row->>'event_key';
 if v_lease is null or row->>'telegram_id' is distinct from ia or (row->>'identity_revision')::timestamptz is distinct from va or row->>'status' is distinct from 'uncertain' then raise exception 'exact claim failed';end if;
 if public.v4_auction_finish_customer_alert(v_key,gen_random_uuid(),'retry',null,60) then raise exception 'wrong lease accepted';end if;
 if public.v4_auction_authorize_customer_alert(v_key,gen_random_uuid()) is not null or public.v4_auction_finish_customer_alert(v_key,v_lease,'sent','123',60) then raise exception 'unapproved dispatch accepted';end if;
 permit:=public.v4_auction_authorize_customer_alert(v_key,v_lease);
 if permit is null or permit->>'dispatch_authorized_at' is null or permit->>'telegram_id' is distinct from ia or permit->>'subscription_generation' is distinct from row->>'subscription_generation' or permit->>'lease' is distinct from row->>'lease' or public.v4_auction_authorize_customer_alert(v_key,v_lease) is not null then raise exception 'one-shot dispatch authorization failed';end if;
 if public.v4_auction_alert_status(wb,b,sb,ib,vb) is not null then raise exception 'logged-out alert status admitted';end if;
 -- Prove the subscription incarnation changes even with identical now() timestamps.
 select x.subscription_generation,x.created_at into strict old_gen,old_created from public.v4_auction_subscriptions x where x.wallet=wa and x.auction_ref=auction;
 if (row->>'subscription_generation')::uuid is distinct from old_gen then raise exception 'claimed subscription generation mismatch';end if;
 if public.v4_auction_set_subscription(wa,auction,false) or not public.v4_auction_set_subscription(wa,auction,true) then raise exception 'unsubscribe/resubscribe fixture failed';end if;
 select x.subscription_generation,x.created_at into strict new_gen,new_created from public.v4_auction_subscriptions x where x.wallet=wa and x.auction_ref=auction;
 if old_created is distinct from new_created or old_gen is not distinct from new_gen then raise exception 'same-transaction subscription generation not rotated';end if;
 if not public.v4_auction_finish_customer_alert(v_key,v_lease,'retry',null,60) or public.v4_auction_finish_customer_alert(v_key,v_lease,'retry',null,60) then raise exception 'exact finish or lease replay failed';end if;
 if not exists(select 1 from public.v4_auction_alert_outbox o where o.event_key=v_key and o.status='suppressed' and o.lease is null and o.attempts=1 and o.message_id is null and o.subscription_generation=old_gen) then raise exception 'revoked subscription retried';end if;
 if public.v4_auction_alert_preference(wa,a,sa,ia,va,false) then raise exception 'opt-out failed';end if;
 if public.v4_auction_claim_customer_alert() is not null or public.v4_auction_queue_customer_alerts()<>0 then raise exception 'revoked alert claimed or queued';end if;
 if (select count(*) from public.v4_auction_alert_outbox where auction_ref in(auction,auction2) and status='suppressed' and message_id is null)<>4 then raise exception 'revoked alerts not fully suppressed';end if;
 if exists(select 1 from public.v4_auction_alert_preferences where wallet=wa) then raise exception 'opt-out retained consent';end if;
 if public.v4_auction_alert_status(wa,a,sa,ia,va) is distinct from '{"telegram_verified":true,"enabled":false,"can_disable":false,"delivery_enabled":false}'::jsonb then raise exception 'opt-out status projection failed';end if;
end $test$;
reset role;
rollback;
select 'PASS R6.2-D exact auction alert preference, legacy/stale/foreign denial, direct-write closure, exact queue and dedup, claim lease, logout and subscription generation suppression, opt-out, rollback';
