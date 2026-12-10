begin;
do $$
declare a uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); id uuid; rev uuid; j jsonb; b uuid:=gen_random_uuid(); bs uuid:=gen_random_uuid(); t timestamptz:=clock_timestamp();
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at) values(s,a,'111','111','recipient',t,t+interval '1 hour'),(bs,b,'333','333','buyer',t,t+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet) values('-100123456789','222','fixturechannel','Fixture','listed',100,'0:'||repeat('a',64));
 insert into public.v4_offchain_orders(request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano) values(gen_random_uuid(),'-100123456789','fixturechannel','222','333','0:'||repeat('b',64),'0:'||repeat('a',64),'recipient',100) returning v4_offchain_orders.id into id;
 if public.v4_offchain_bind_recipient(b,bs,'333',t,id) then raise exception 'Wrong username accepted';end if;
 if not public.v4_offchain_bind_recipient(a,s,'111',t,id) then raise exception 'Recipient not bound';end if;
 -- Seed only as database owner in a rolled-back isolated CI database.
 insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at) values(id,'-100123456789',-3,'0:'||repeat('c',64),repeat('d',64),repeat('e',64),t-interval '25 hours') returning revision into rev;
 update public.v4_offchain_channels set state='suspended' where chat_id='-100123456789';
 begin
  update public.v4_offchain_channels set state='listed' where chat_id='-100123456789';
  raise exception 'Guard failed' using errcode='XX000';
 exception when raise_exception then null;
 end;
 if public.v4_offchain_cancel_reservation(b,bs,'333',t,id) then raise exception 'Funded order cancelled as unpaid';end if;
 if public.v4_offchain_request_delivery_cancel(a,s,'111',t,id) then raise exception 'Unauthorized cancel';end if;
 if not public.v4_offchain_request_delivery_cancel(b,bs,'333',t,id) then raise exception 'Cancel rejected';end if;
 if public.v4_offchain_delivery_observe(id,rev,'recipient_owner') then raise exception 'Stale observation applied';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=id;
 if not public.v4_offchain_delivery_observe(id,rev,'seller_owner') then raise exception 'Observation not saved';end if;
 if not exists(select 1 from public.v4_offchain_delivery where order_id=id and state='cancel_review') then raise exception 'Refund before notice';end if;
 j:=public.v4_offchain_claim_notice();
 if j->>'kind'<>'cancel' then raise exception 'Notice missing';end if;
 if not public.v4_offchain_finish_notice(id,'cancel',(j->>'lease_id')::uuid,true) then raise exception 'Notice ack failed';end if;
 update public.v4_offchain_delivery set cancellation_requested_at=t-interval '2 hours',cancellation_notice_at=t-interval '61 minutes' where order_id=id;
 select revision into rev from public.v4_offchain_delivery where order_id=id;
 perform public.v4_offchain_delivery_observe(id,rev,'seller_owner');
 if not exists(select 1 from public.v4_offchain_delivery where order_id=id and state='refund_review') then raise exception 'Refund review missing';end if;
 select revision into rev from public.v4_offchain_delivery where order_id=id;
 perform public.v4_offchain_delivery_observe(id,rev,'recipient_owner');
 if not exists(select 1 from public.v4_offchain_delivery where order_id=id and state='delivery_review') then raise exception 'Delivery overrides refund review';end if;
 if has_table_privilege('service_role','public.v4_offchain_delivery','INSERT') or has_function_privilege('authenticated','public.v4_offchain_delivery_observe(uuid,uuid,text)','EXECUTE') then raise exception 'Payment admission or public privilege exposed';end if;
end $$;
rollback;
