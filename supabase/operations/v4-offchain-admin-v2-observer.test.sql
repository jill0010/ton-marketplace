begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); oid uuid; rev uuid; t timestamptz:=clock_timestamp(); epoch bigint:=floor(extract(epoch from clock_timestamp())); j jsonb; e jsonb; rejected boolean; notice jsonb;
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at) values(s,a,'333','333','buyer',t,t+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state) values('-100987654321','222','testchannel','Test','draft') returning revision into rev;
 insert into public.v4_offchain_testnet_pilot(chat_id,seller_id,buyer_id,recipient_id,recipient_username,seller_wallet,buyer_wallet,price_nano)
 values('-100987654321','222','333','333','buyer','0:'||repeat('a',64),'0:'||repeat('b',64),10000000);
 oid:=public.v4_offchain_lock_testnet_pilot(a,s,'333',t,'-100987654321',rev,'buyer');

 if not public.v4_channel_v2_enroll(oid,repeat('8',64)) or not public.v4_channel_v2_enroll(oid,repeat('8',64)) then raise exception 'Enrollment failed';end if;
 j:=jsonb_build_object('orderId',oid,'networkGlobalId',-3,'escrowVersion',2,'vault','0:'||repeat('c',64),'codeHash',repeat('8',64),'dataHash',repeat('d',64),'bodyHash',repeat('e',64),'recipientCommitment',repeat('f',64),'quoteCreatedAt',epoch,'payUntil',epoch+300,'amountNano','210000000');
 rejected:=false;
 begin perform public.v4_offchain_prepare_testnet_payment(oid,j||jsonb_build_object('codeHash','bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e'));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Legacy collision accepted';end if;
 if not public.v4_channel_v2_prepare_payment(oid,j) or not public.v4_channel_v2_prepare_payment(oid,j) then raise exception 'V2 intent missing';end if;
 rejected:=false;
 begin perform public.v4_channel_v2_prepare_payment(oid,j||jsonb_build_object('bodyHash',repeat('a',64)));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Mutable V2 intent';end if;
 e:=j||jsonb_build_object('paymentAuthenticated',true,'unchangedFundedState',true,'syntheticFixtureOnly',false,'mayBroadcast',false,'fundedAt',epoch,'vaultTransactionHash',repeat('1',64),'evidenceHash',repeat('2',64));
 rejected:=false;
 begin perform public.v4_channel_v2_admit_payment(oid,e||jsonb_build_object('escrowVersion',1));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Wrong ABI admitted';end if;
 if not public.v4_channel_v2_admit_payment(oid,e) or not public.v4_channel_v2_admit_payment(oid,e) then raise exception 'Synthetic fixture admission failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and vault=e->>'vault' and state='awaiting_delivery') then raise exception 'Missing delivery';end if;

 -- A V2 order remains observable through the existing narrow service-role RPC.
 execute 'set local role service_role';
 if jsonb_array_length(public.v4_offchain_delivery_due_for_pilot(oid))<>1 then raise exception 'V2 observation missing';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 if not public.v4_offchain_delivery_observe(oid,rev,'seller_owner') then raise exception 'V2 observation failed';end if;
 if public.v4_channel_timeout_cancel(oid) then raise exception 'Early timeout';end if;
 execute 'reset role';
 update public.v4_offchain_delivery set funded_at=t-interval '8 days',observed_at=clock_timestamp() where order_id=oid;
 execute 'set local role service_role';
 if not public.v4_channel_timeout_cancel(oid) or public.v4_channel_timeout_cancel(oid) then raise exception 'V2 timeout or dedup failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='cancel_review' and cancellation_source='timeout' and cancellation_notice_at is null) then raise exception 'Wrong timeout state';end if;
 notice:=public.v4_offchain_claim_pilot_cancel_notice(oid);
 if notice->>'kind' is distinct from 'cancel' then raise exception 'Missing V2 cancellation notice';end if;
 if not public.v4_offchain_finish_pilot_cancel_notice(oid,'cancel',(notice->>'lease_id')::uuid,true) then raise exception 'Notice ack failed';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 if not public.v4_offchain_delivery_observe(oid,rev,'seller_owner') then raise exception 'Observation failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='cancel_review') then raise exception 'Protection bypassed';end if;
 execute 'reset role';
 if has_table_privilege('service_role','v4_channel_admin_private.v2_intents','SELECT') or has_function_privilege('authenticated','public.v4_channel_timeout_cancel(uuid)','EXECUTE') then raise exception 'Private ledger exposed';end if;
 if exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=oid) then raise exception 'Unexpected fund admission';end if;
end $$;
rollback;
