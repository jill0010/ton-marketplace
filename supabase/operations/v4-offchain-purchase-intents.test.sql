-- Disposable fixture only; wallet proof stubs and all data roll back.
begin;
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,proof_expires_at timestamptz)
language sql as $fn$
 select case $1 when '10000000-0000-4000-8000-000000000211'::uuid then '0:'||repeat('b',64)
 when '10000000-0000-4000-8000-000000000212'::uuid then '0:'||repeat('c',64)
 when '10000000-0000-4000-8000-000000000213'::uuid then '0:'||repeat('a',64) end,
 '-239'::text,now()+interval '1 hour'
$fn$;
-- Ensure both table and RPC are inaccessible to untrusted client roles.
do $fn$ begin
 if has_table_privilege('anon','public.v4_offchain_purchase_intents','SELECT') or has_table_privilege('authenticated','public.v4_offchain_purchase_intents','INSERT') or has_function_privilege('authenticated','public.v4_offchain_prepare_intent(uuid,uuid,text,timestamptz,text,text,text,text,uuid)','EXECUTE') or has_function_privilege('anon','public.v4_offchain_confirm_intent_recipient(uuid,uuid,text,timestamptz,text)','EXECUTE') then raise exception 'Intent permissions leaked';end if;
end $fn$;
set local role service_role;
do $fn$
declare
 a uuid:='10000000-0000-4000-8000-000000000211'; b uuid:='10000000-0000-4000-8000-000000000212'; s uuid:='10000000-0000-4000-8000-000000000213';
 sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); ss uuid:=gen_random_uuid();
 v timestamptz:=now(); epoch uuid; obs uuid; r uuid:=gen_random_uuid(); i uuid; i2 uuid; i3 uuid; j jsonb; before_orders bigint; before_delivery bigint;
 ch text:='-100999002011'; ch2 text:='-100999002012'; seller text:='999002013'; buyer text:='999002011'; other text:='999002012';
 wb text:='0:'||repeat('b',64); wc text:='0:'||repeat('c',64); ws text:='0:'||repeat('a',64);
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at)
 values(sa,a,buyer,'p22-buyer','p22buyer',v,v+interval '1 hour'),(sb,b,other,'p22-other','p22other',v,v+interval '1 hour'),(ss,s,seller,'p22-seller','p22seller',v,v+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
 values(ch,seller,'p22fixtureone','P2.2 fixture','listed',20000000000,ws) returning purchase_epoch,revision into epoch,obs;
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
 values(ch2,seller,'p22fixturetwo','P2.2 fixture','listed',20000000000,ws);
 select count(*) into before_orders from public.v4_offchain_orders;
 select count(*) into before_delivery from public.v4_offchain_delivery;
 j:=public.v4_offchain_prepare_intent(a,sa,buyer,v,ch,'20000000000',wb,'p22buyer',r);
 i:=(j->>'id')::uuid;
 if i is null or j->>'status'<>'prepared' or j->>'payment_enabled'<>'false' or j->>'may_broadcast'<>'false' or j->>'reserve_nano'<>'200000000' then raise exception 'Intent preview invalid';end if;
 if (public.v4_offchain_prepare_intent(a,sa,buyer,v,ch,'20000000000',wb,'p22buyer',r)->>'id')::uuid is distinct from i then raise exception 'Retry failed';end if;
 begin perform public.v4_offchain_prepare_intent(a,sa,buyer,v,ch2,'20000000000',wb,'p22buyer',r);raise exception 'Changed request accepted';exception when raise_exception then if sqlerrm<>'Request mismatch' then raise;end if;end;
 i2:=(public.v4_offchain_prepare_intent(b,sb,other,v,ch,'20000000000',wc,'p22other',gen_random_uuid())->>'id')::uuid;
 i3:=(public.v4_offchain_prepare_intent(a,sa,buyer,v,ch2,'20000000000',wb,'p22other',gen_random_uuid())->>'id')::uuid;
 if i2 is null or i2=i or i3 is null or public.v4_offchain_intent_status(i3)<>'recipient_pending' then raise exception 'Nonexclusive preparation failed';end if;
 if (public.v4_offchain_catalog(ch,0)->0->>'reserved')::boolean is distinct from false or (public.v4_offchain_catalog(ch2,0)->0->>'reserved')::boolean is distinct from false then raise exception 'Unexpected listing lock';end if;
 if public.v4_offchain_read_intent(b,sb,other,v,i) is not null then raise exception 'Private quote leaked';end if;
 if public.v4_offchain_issue_intent_code(b,sb,other,v,i3,repeat('a',64)) then raise exception 'Nonbuyer issued code';end if;
 if not public.v4_offchain_issue_intent_code(a,sa,buyer,v,i3,repeat('a',64)) then raise exception 'Code issue failed';end if;
 if public.v4_offchain_preview_intent_recipient(a,sa,buyer,v,repeat('a',64)) is not null then raise exception 'Wrong recipient previewed';end if;
 if public.v4_offchain_confirm_intent_recipient(a,sa,buyer,v,repeat('a',64)) then raise exception 'Wrong recipient accepted';end if;
 if not public.v4_offchain_issue_intent_code(a,sa,buyer,v,i3,repeat('b',64)) then raise exception 'Code rotation failed';end if;
 if public.v4_offchain_confirm_intent_recipient(b,sb,other,v,repeat('a',64)) then raise exception 'Old code accepted';end if;
 j:=public.v4_offchain_preview_intent_recipient(b,sb,other,v,repeat('b',64));
 if j is null or j->>'username'<>'p22fixturetwo' or j ? 'buyer_wallet' or j ? 'id' then raise exception 'Recipient preview invalid';end if;
 if not public.v4_offchain_confirm_intent_recipient(b,sb,other,v,repeat('b',64)) or public.v4_offchain_intent_status(i3)<>'prepared' then raise exception 'Recipient confirmation failed';end if;
 if public.v4_offchain_confirm_intent_recipient(b,sb,other,v,repeat('b',64)) then raise exception 'Consumed code accepted';end if;
 if public.v4_offchain_issue_intent_code(a,sa,buyer,v,i3,repeat('c',64)) then raise exception 'Confirmed recipient reopened';end if;
 begin perform public.v4_offchain_prepare_intent(s,ss,seller,v,ch,'20000000000',ws,'p22seller',gen_random_uuid());raise exception 'Self purchase accepted';exception when raise_exception then if sqlerrm<>'Self purchase' then raise;end if;end;
 begin perform public.v4_offchain_prepare_intent(a,sa,buyer,v,ch,'20000000000',wc,'p22buyer',gen_random_uuid());raise exception 'Wrong wallet accepted';exception when raise_exception then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 if not public.v4_offchain_observe(ch,obs,'verified') then raise exception 'Observation failed';end if;
 if (select purchase_epoch from public.v4_offchain_channels where chat_id=ch) is distinct from epoch or public.v4_offchain_intent_status(i)<>'prepared' then raise exception 'Routine observation invalidated preview';end if;
 update public.v4_offchain_channels set price_nano=21000000000 where chat_id=ch;
 if public.v4_offchain_intent_status(i)<>'invalidated' or public.v4_offchain_intent_status(i2)<>'invalidated' then raise exception 'Reprice did not invalidate';end if;
 update public.v4_offchain_channels set price_nano=20000000000 where chat_id=ch;
 if public.v4_offchain_intent_status(i)<>'invalidated' then raise exception 'Old price epoch resurrected';end if;
 update public.v4_offchain_channels set state='suspended' where chat_id=ch2;
 if public.v4_offchain_intent_status(i3)<>'invalidated' then raise exception 'Ownership loss not invalidated';end if;
 if (select count(*) from public.v4_offchain_orders)<>before_orders or (select count(*) from public.v4_offchain_delivery)<>before_delivery then raise exception 'Intent mutated orders or delivery';end if;
end $fn$;
reset role;
-- Test expired state without sleeping, with owner-only fixture mutation.
update public.v4_offchain_purchase_intents set created_at=now()-interval '20 minutes',expires_at=now()-interval '10 minutes' where chat_id='-100999002011';
set local role service_role;
do $fn$ begin
 if exists(select 1 from public.v4_offchain_purchase_intents where chat_id='-100999002011' and public.v4_offchain_intent_status(id)<>'expired') then raise exception 'Expiry failed';end if;
end $fn$;
rollback;
