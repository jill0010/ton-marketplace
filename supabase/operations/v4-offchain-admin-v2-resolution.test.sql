begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); oid uuid; rev uuid; t timestamptz:=clock_timestamp(); epoch bigint:=floor(extract(epoch from clock_timestamp())); j jsonb; e jsonb; rejected boolean; notice jsonb; ctx jsonb; report jsonb; now_epoch bigint;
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
 update public.v4_offchain_delivery set state='delivery_review',observation='recipient_owner' where order_id=oid;
 if public.v4_channel_execution_clear(oid,'settlement') then raise exception 'Legacy execution enabled';end if;
 update public.v4_offchain_delivery set state='disputed',observation='unknown',funded_at=t-interval '26 hours' where order_id=oid;
 insert into v4_channel_admin_private.agreements(id,order_id,proposer,kind,buyer_principal,seller_principal,reason) values('10000000-0000-4000-8000-000000000191',oid,'buyer','split',3000000,7000000,'Fixture split proposal');
 insert into v4_channel_admin_private.agreement_votes(agreement_id,side,request_id,accepted) values('10000000-0000-4000-8000-000000000191','buyer',gen_random_uuid(),true),('10000000-0000-4000-8000-000000000191','seller',gen_random_uuid(),true);
 if not v4_channel_admin_private.v2_review_eligible(oid) then raise exception 'V2 review not eligible';end if;
 perform set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
 perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
 execute 'set local role authenticated';
 if not public.v4_channel_admin_decide_agreement(oid,'10000000-0000-4000-8000-000000000191',true,'Fixture approved',gen_random_uuid()) then raise exception 'Review failed';end if;
 execute 'reset role';
 if public.v4_channel_v2_approved_split(oid)->>'buyerPrincipalNano' is distinct from '3000000' then raise exception 'Missing bound approval';end if;
 if exists(select 1 from v4_channel_admin_private.dispatch_admissions where order_id=oid) then raise exception 'Unexpected dispatch';end if;
 if has_function_privilege('service_role','public.v4_channel_v2_admit_payment(uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.v4_channel_v2_approved_split(uuid)','EXECUTE') then raise exception 'Private RPC exposed';end if;

 ctx:=public.v4_channel_v2_resolution_context(oid,3);
 if ctx is null or public.v4_channel_v2_resolution_context(oid,1) is not null then raise exception 'Wrong V2 context';end if;
 now_epoch:=floor(extract(epoch from clock_timestamp()));
 if public.v4_channel_v2_admit_reviewed_dispatch(oid,ctx||jsonb_build_object('outcome',2),repeat('3',64),repeat('4',64),repeat('5',64),now_epoch,now_epoch+300) then raise exception 'Unreviewed refund admitted';end if;
 if not public.v4_channel_v2_admit_reviewed_dispatch(oid,ctx,repeat('3',64),repeat('4',64),repeat('5',64),now_epoch,now_epoch+300) then raise exception 'V2 binding failed';end if;
 if public.v4_channel_v2_admit_reviewed_dispatch(oid,ctx,repeat('3',64),repeat('4',64),repeat('5',64),now_epoch,now_epoch+300) then raise exception 'Duplicate admission';end if;
 report:=jsonb_build_object('orderId',oid,'escrowVersion',2,'networkGlobalId',-3,'vault',e->>'vault','outcome',3,'statementHash',repeat('3',64),'decisionEvidenceHash',repeat('4',64),'agreementHash',repeat('5',64),'paymentEvidenceHash',e->>'evidenceHash','dispatchAt',now_epoch,'dispatchTransactionHash',repeat('6',64),'evidenceHash',repeat('7',64),'historicalReceiptsAuthenticated',true,'mayBroadcast',false,'mayCloseOrder',false,
 'receipts',jsonb_build_array(jsonb_build_object('kind',5,'destination','0:'||repeat('b',64),'amountNano','203000000','creditedNano','203000000','transactionHash',repeat('8',64),'messageHash',repeat('9',64)),jsonb_build_object('kind',6,'destination','0:'||repeat('a',64),'amountNano','7000000','creditedNano','7000000','transactionHash',repeat('a',64),'messageHash',repeat('b',64))));
 rejected:=false;
 begin perform public.v4_channel_v2_close_resolution(oid,jsonb_set(report,'{receipts,0,amountNano}','"203000001"'));exception when raise_exception then rejected:=true;end;
 if not rejected then raise exception 'Wrong amount closed';end if;
 if not public.v4_channel_v2_close_resolution(oid,report) or not public.v4_channel_v2_close_resolution(oid,report) then raise exception 'V2 close failed';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=oid and state='split_settled') or not exists(select 1 from public.v4_offchain_orders where id=oid and state='split_settled') then raise exception 'Split not closed distinctly';end if;
 if has_function_privilege('service_role','public.v4_channel_v2_close_resolution(uuid,jsonb)','EXECUTE') then raise exception 'Service role closure exposed';end if;
end $$;
rollback;
