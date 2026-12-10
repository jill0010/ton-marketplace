begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); oid uuid; rev uuid; t timestamptz:=clock_timestamp(); epoch bigint:=floor(extract(epoch from clock_timestamp())); j jsonb; e jsonb; rejected boolean;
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
 if has_function_privilege('service_role','public.v4_offchain_admit_testnet_payment(uuid,jsonb)','EXECUTE') or has_table_privilege('authenticated','public.v4_offchain_testnet_payment_intents','SELECT') then raise exception 'Exposed admission';end if;
end $$;
rollback;
