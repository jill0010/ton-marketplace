begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); oid uuid; rev uuid; t timestamptz:=clock_timestamp(); epoch bigint:=floor(extract(epoch from clock_timestamp())); j jsonb; e jsonb; rejected boolean; notice jsonb; report jsonb; delivery_row public.v4_offchain_delivery%rowtype; sent timestamptz;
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
 -- Only isolated CI rows are time-shifted. Production timestamps stay immutable.
 if public.v4_offchain_request_pilot_cancel(a,s,'333',t,oid) then raise exception 'Early cancellation';end if;
 update public.v4_offchain_delivery set funded_at=t-interval '26 hours' where order_id=oid;
 if public.v4_offchain_request_pilot_cancel(a,s,'222',t,oid) then raise exception 'Wrong buyer';end if;
 if not public.v4_offchain_request_pilot_cancel(a,s,'333',t,oid) then raise exception 'Cancellation rejected';end if;
 if public.v4_offchain_claim_pilot_cancel_notice(gen_random_uuid()) is not null then raise exception 'Cross-order notice';end if;
 notice:=public.v4_offchain_claim_pilot_cancel_notice(oid);
 if notice->>'kind' is distinct from 'cancel' or notice->>'order_id' is distinct from oid::text then raise exception 'Wrong notice';end if;
 if public.v4_offchain_finish_pilot_cancel_notice(oid,'cancel',gen_random_uuid(),true) then raise exception 'Wrong lease';end if;
 if not public.v4_offchain_finish_pilot_cancel_notice(oid,'cancel',(notice->>'lease_id')::uuid,true) then raise exception 'Notice ack failed';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 perform public.v4_offchain_delivery_observe(oid,rev,'seller_owner');
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='cancel_review') then raise exception 'Early refund review';end if;
 update public.v4_offchain_delivery set cancellation_requested_at=t-interval '2 hours',cancellation_notice_at=t-interval '61 minutes' where order_id=oid;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 perform public.v4_offchain_delivery_observe(oid,rev,'unknown');
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 perform public.v4_offchain_delivery_observe(oid,rev,'seller_owner');
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='refund_review') then raise exception 'Refund eligibility did not recover';end if;

 -- CI-only timestamps, never shorten actual chain timing.
 update public.v4_offchain_delivery_notices set sent_at=t-interval '61 minutes 1 second' where order_id=oid and kind='cancel';
 select * into delivery_row from public.v4_offchain_delivery where order_id=oid;
 select n.sent_at into sent from public.v4_offchain_delivery_notices n where n.order_id=oid and n.kind='cancel';
 report:=jsonb_build_object('orderId',oid,'networkGlobalId',-3,'outcome',2,'vault',delivery_row.vault,'statementHash',repeat('3',64),'dispatchTransactionHash',repeat('4',64),'dispatchAuthenticated',true,'recipientReceiptsVerified',true,'syntheticFixtureOnly',false,'mayBroadcast',false,'evidenceHash',repeat('5',64),'decisionEvidenceHash',repeat('a',64),'dispatchAt',floor(extract(epoch from clock_timestamp()))::bigint,'cancellationEvidence',jsonb_build_object('orderId',oid,'networkGlobalId',-3,'vault',delivery_row.vault,'paymentEvidenceHash',delivery_row.payment_evidence_hash,'paymentTransactionHash',delivery_row.payment_tx_hash,'chatId',delivery_row.chat_id,'recipientId','333','observation','seller_owner','recipientSeenAt',null,'fundedAt',delivery_row.funded_at,'cancellationRequestedAt',delivery_row.cancellation_requested_at,'cancellationNoticeAt',delivery_row.cancellation_notice_at,'cancelNoticeSentAt',sent,'observedAt',delivery_row.observed_at-interval '1 second'),'receipts',jsonb_build_array(jsonb_build_object('kind',4,'destination','0:'||repeat('b',64),'amountNano','210000000','creditedNano','210000000','transactionHash',repeat('6',64),'messageHash',repeat('8',64))));
 rejected:=false;begin perform public.v4_offchain_close_testnet_refund(oid,jsonb_set(report,'{receipts,0,creditedNano}','"1"'));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Invalid refund amount accepted';end if;
 if not public.v4_offchain_close_testnet_refund(oid,report) or not public.v4_offchain_close_testnet_refund(oid,report) then raise exception 'Refund close failed';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=oid;
 if public.v4_offchain_delivery_observe(oid,rev,'recipient_owner') then raise exception 'Refund reopened';end if;
 if not exists(select 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id where d.order_id=oid and d.state='refunded' and o.state='refunded') then raise exception 'Missing refunded terminal state';end if;
 if has_function_privilege('service_role','public.v4_offchain_close_testnet_refund(uuid,jsonb)','EXECUTE') or has_table_privilege('service_role','public.v4_offchain_testnet_refunds','INSERT') then raise exception 'Exposed refund closure';end if;
end $$;
rollback;
