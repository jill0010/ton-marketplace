begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); oid uuid; rev uuid; t timestamptz:=clock_timestamp(); epoch bigint:=floor(extract(epoch from clock_timestamp())); j jsonb; e jsonb; rejected boolean; notice jsonb;
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at) values(s,a,'333','333','buyer',t,t+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state) values('-100987654321','222','testchannel','Test','draft') returning revision into rev;
 insert into public.v4_offchain_testnet_pilot(chat_id,seller_id,buyer_id,recipient_id,recipient_username,seller_wallet,buyer_wallet,price_nano)
 values('-100987654321','222','333','333','buyer','0:'||repeat('a',64),'0:'||repeat('b',64),10000000);
 oid:=public.v4_offchain_lock_testnet_pilot(a,s,'333',t,'-100987654321',rev,'buyer');
 j:=jsonb_build_object('orderId',oid,'networkGlobalId',-3,'vault','0:'||repeat('c',64),'codeHash','bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e','dataHash',repeat('d',64),'bodyHash',repeat('e',64),'recipientCommitment',repeat('f',64),'quoteCreatedAt',epoch,'payUntil',epoch+300,'amountNano','210000000');
 if not public.v4_offchain_prepare_testnet_payment(oid,j) then raise exception 'Intent missing';end if;
 rejected:=false;
 begin perform public.v4_offchain_prepare_testnet_payment(oid,j||jsonb_build_object('vault','0:'||repeat('9',64)));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Intent replaced';end if;
 e:=jsonb_build_object('orderId',oid,'networkGlobalId',-3,'vault','0:'||repeat('c',64),'amountNano','210000000','paymentAuthenticated',true,'unchangedFundedState',true,'syntheticFixtureOnly',false,'fundedAt',epoch,'vaultTransactionHash',repeat('1',64),'evidenceHash',repeat('2',64));
 rejected:=false;
 begin perform public.v4_offchain_admit_testnet_payment(oid,e||jsonb_build_object('syntheticFixtureOnly',true));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Synthetic admitted';end if;
 -- Owner-only synthetic SQL regression; no real funding asserted.
 if not public.v4_offchain_admit_testnet_payment(oid,e) or not public.v4_offchain_admit_testnet_payment(oid,e) then raise exception 'Admission failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery d where d.order_id=oid and d.state='awaiting_delivery') or not exists(select 1 from public.v4_offchain_delivery_notices n where n.order_id=oid and n.kind='delivery') then raise exception 'Atomic delivery admission failed';end if;

 -- Timeout starts only after the current effective deadline, and never
 -- changes the existing refund or delivery permission model.
 update public.v4_offchain_delivery set funded_at=t-interval '8 days',observation='seller_owner',observed_at=clock_timestamp() where order_id=oid;
 insert into v4_channel_admin_private.agreements(id,order_id,proposer,kind,extension_days,reason) values('10000000-0000-4000-8000-000000000181',oid,'buyer','extend',2,'Fixture approved extension');
 insert into v4_channel_admin_private.agreement_decisions(agreement_id,request_id,actor,accepted,reason,new_deadline) values('10000000-0000-4000-8000-000000000181',gen_random_uuid(),a,true,'Fixture approved extension',t+interval '1 day');
 execute 'set local role service_role';
 if public.v4_channel_timeout_cancel(oid) then raise exception 'Approved extension ignored';end if;
 execute 'reset role';
 -- Time shift isolated synthetic deadline and funding only.
 update v4_channel_admin_private.agreement_decisions set new_deadline=t-interval '1 hour' where agreement_id='10000000-0000-4000-8000-000000000181';
 update public.v4_offchain_delivery set observation='unknown' where order_id=oid;
 execute 'set local role service_role';
 if public.v4_channel_timeout_cancel(oid) then raise exception 'Unknown ownership permitted';end if;
 update public.v4_offchain_delivery set observation='seller_owner',observed_at=clock_timestamp() where order_id=oid;
 if not public.v4_channel_timeout_cancel(oid) or public.v4_channel_timeout_cancel(oid) then raise exception 'Timeout admission or dedup failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='cancel_review' and cancellation_source='timeout' and cancellation_notice_at is null) then raise exception 'Wrong timeout state';end if;
 if (select count(*) from public.v4_offchain_delivery_notices where order_id=oid and kind='cancel')<>1 then raise exception 'Notice missing';end if;
 notice:=public.v4_offchain_claim_pilot_cancel_notice(oid);
 if notice->>'kind' is distinct from 'cancel' then raise exception 'Existing cancellation notice not available';end if;
 if not public.v4_offchain_finish_pilot_cancel_notice(oid,'cancel',(notice->>'lease_id')::uuid,true) then raise exception 'Notice acknowledgement failed';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 perform public.v4_offchain_delivery_observe(oid,rev,'seller_owner');
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='cancel_review') then raise exception 'Protection period bypassed';end if;
 execute 'reset role';
 if has_function_privilege('authenticated','public.v4_channel_timeout_cancel(uuid)','EXECUTE') or has_function_privilege('anon','public.v4_channel_timeout_cancel(uuid)','EXECUTE') then raise exception 'Public timeout RPC';end if;
 if has_table_privilege('service_role','public.v4_offchain_testnet_payment_intents','SELECT') then raise exception 'Private intent exposed';end if;
end $$;
rollback;
