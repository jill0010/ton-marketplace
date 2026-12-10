begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); oid uuid; rev uuid; t timestamptz:=clock_timestamp(); epoch bigint:=floor(extract(epoch from clock_timestamp())); j jsonb; e jsonb; p jsonb; rejected boolean;
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at) values(s,a,'333','333','buyer',t,t+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state) values('-100987654321','222','testchannel','Test','draft') returning revision into rev;
 insert into public.v4_offchain_testnet_pilot(chat_id,seller_id,buyer_id,recipient_id,recipient_username,seller_wallet,buyer_wallet,price_nano) values('-100987654321','222','333','333','buyer','0:'||repeat('a',64),'0:'||repeat('b',64),10000000);
 oid:=public.v4_offchain_lock_testnet_pilot(a,s,'333',t,'-100987654321',rev,'buyer');
 j:=jsonb_build_object('orderId',oid,'networkGlobalId',-3,'vault','0:'||repeat('c',64),'codeHash','bf4a8cd49578369835fec2731e8f0c6a36dc34116adcb840f9a9196a6fc3c42e','dataHash',repeat('d',64),'bodyHash',repeat('e',64),'recipientCommitment',repeat('f',64),'quoteCreatedAt',epoch,'payUntil',epoch+300,'amountNano','210000000');
 perform public.v4_offchain_prepare_testnet_payment(oid,j);
 e:=jsonb_build_object('orderId',oid,'networkGlobalId',-3,'vault','0:'||repeat('c',64),'amountNano','210000000','paymentAuthenticated',true,'unchangedFundedState',true,'syntheticFixtureOnly',false,'fundedAt',epoch,'vaultTransactionHash',repeat('1',64),'evidenceHash',repeat('2',64));
 perform public.v4_offchain_admit_testnet_payment(oid,e);
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 perform public.v4_offchain_delivery_observe(oid,rev,'recipient_owner');
 p:=jsonb_build_object('orderId',oid,'networkGlobalId',-3,'vault','0:'||repeat('c',64),'statementHash',repeat('3',64),'dispatchTransactionHash',repeat('4',64),'dispatchAuthenticated',true,'recipientReceiptsVerified',true,'syntheticFixtureOnly',false,'mayBroadcast',false,'evidenceHash',repeat('5',64),'receipts',jsonb_build_array(
 jsonb_build_object('kind',1,'destination','0:'||repeat('a',64),'amountNano','10000000','creditedNano','10000000','transactionHash',repeat('6',64),'messageHash',repeat('8',64)),
 jsonb_build_object('kind',3,'destination','0:'||repeat('b',64),'amountNano','200000000','creditedNano','200000000','transactionHash',repeat('7',64),'messageHash',repeat('9',64))));
 rejected:=false;begin perform public.v4_offchain_close_testnet_delivery(oid,p||jsonb_build_object('recipientReceiptsVerified',false));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Unverified closure';end if;
 rejected:=false;begin perform public.v4_offchain_close_testnet_delivery(oid,jsonb_set(p,'{receipts,0,creditedNano}','"1"'));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Wrong receipt closed';end if;
 if not public.v4_offchain_close_testnet_delivery(oid,p) or not public.v4_offchain_close_testnet_delivery(oid,p) then raise exception 'Idempotent close failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id where d.order_id=oid and d.state='settled' and o.state='settled') then raise exception 'Terminal state absent';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 if public.v4_offchain_delivery_observe(oid,rev,'unknown') then raise exception 'Terminal observation overwritten';end if;
 rejected:=false;begin perform public.v4_offchain_close_testnet_delivery(oid,p||jsonb_build_object('evidenceHash',repeat('0',64)));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Conflicting evidence accepted';end if;
 if has_function_privilege('service_role','public.v4_offchain_close_testnet_delivery(uuid,jsonb)','EXECUTE') or has_table_privilege('authenticated','public.v4_offchain_testnet_settlements','SELECT') or has_table_privilege('service_role','public.v4_offchain_testnet_settlements','INSERT') then raise exception 'Closure exposed';end if;
end $$;
rollback;
