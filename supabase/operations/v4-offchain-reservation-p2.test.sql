-- P2 isolated fixture only; all identities, orders and wallet proof stubs roll back.
begin;
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,proof_expires_at timestamptz)
language sql as $fn$
 select case $1 when '10000000-0000-4000-8000-000000000201'::uuid then '0:'||repeat('b',64)
 when '10000000-0000-4000-8000-000000000202'::uuid then '0:'||repeat('c',64)
 when '10000000-0000-4000-8000-000000000203'::uuid then '0:'||repeat('a',64) end,
 '-239'::text,now()+interval '1 hour'
$fn$;
set local role service_role;
do $fn$
declare
 a uuid:='10000000-0000-4000-8000-000000000201'; b uuid:='10000000-0000-4000-8000-000000000202'; s uuid:='10000000-0000-4000-8000-000000000203';
 sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); ss uuid:=gen_random_uuid();
 v timestamptz:=now(); rev uuid; rev2 uuid; request uuid:=gen_random_uuid(); oid uuid; next_id uuid;
 ch text:='-100999002001'; ch2 text:='-100999002002'; seller text:='999002003'; buyer text:='999002001'; other text:='999002002';
 wb text:='0:'||repeat('b',64); wc text:='0:'||repeat('c',64); ws text:='0:'||repeat('a',64);
begin
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at)
 values(sa,a,buyer,'p2-buyer','p2buyer',v,v+interval '1 hour'),(sb,b,other,'p2-other','p2other',v,v+interval '1 hour'),(ss,s,seller,'p2-seller','p2seller',v,v+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
 values(ch,seller,'p2fixtureone','P2 fixture','listed',20000000000,ws) returning revision into rev;
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
 values(ch2,seller,'p2fixturetwo','P2 fixture','listed',20000000000,ws) returning revision into rev2;
 oid:=public.v4_offchain_reserve(a,sa,buyer,v,ch,rev,'20000000000',wb,'p2buyer',request);
 if oid is null then raise exception 'Reserve failed';end if;
 if public.v4_offchain_reserve(a,sa,buyer,v,ch,rev,'20000000000',wb,'p2buyer',request) is distinct from oid then raise exception 'Idempotent retry failed';end if;
 if (public.v4_offchain_catalog(ch,0)->0->>'reserved')::boolean is distinct from true then raise exception 'Public lock missing';end if;
 if not exists(select 1 from public.v4_offchain_orders where id=oid and expires_at-created_at between interval '4 minutes 59 seconds' and interval '5 minutes 1 second' and recipient_telegram_id=buyer) then raise exception 'Reservation terms mismatch';end if;
 begin perform public.v4_offchain_reserve(b,sb,other,v,ch,rev,'20000000000',wc,'p2other',gen_random_uuid());raise exception 'Duplicate channel accepted';exception when raise_exception then if sqlerrm<>'Already reserved' then raise;end if;end;
 begin perform public.v4_offchain_reserve(a,sa,buyer,v,ch2,rev2,'20000000000',wb,'p2buyer',gen_random_uuid());raise exception 'Duplicate buyer accepted';exception when raise_exception then if sqlerrm<>'Already reserved' then raise;end if;end;
 begin perform public.v4_offchain_reserve(s,ss,seller,v,ch2,rev2,'20000000000',ws,'p2seller',gen_random_uuid());raise exception 'Self purchase accepted';exception when raise_exception then if sqlerrm<>'Self purchase' then raise;end if;end;
 if public.v4_offchain_cancel_reservation(b,sb,other,v,oid) then raise exception 'Other buyer cancelled order';end if;
 if jsonb_array_length(public.v4_offchain_order_snapshot(other))<>0 then raise exception 'Private order leaked';end if;
 if not public.v4_offchain_cancel_reservation(a,sa,buyer,v,oid) then raise exception 'Cancel failed';end if;
 if (public.v4_offchain_catalog(ch,0)->0->>'reserved')::boolean is distinct from false then raise exception 'Cancel did not release';end if;
 oid:=public.v4_offchain_reserve(b,sb,other,v,ch,rev,'20000000000',wc,'p2other',gen_random_uuid());
 update public.v4_offchain_orders set expires_at=now()-interval '1 second' where id=oid;
 if (public.v4_offchain_catalog(ch,0)->0->>'reserved')::boolean is distinct from false then raise exception 'Expired public lock';end if;
 next_id:=public.v4_offchain_reserve(a,sa,buyer,v,ch,rev,'20000000000',wb,'p2buyer',gen_random_uuid());
 if next_id=oid or not exists(select 1 from public.v4_offchain_orders where id=oid and state='expired') then raise exception 'Expired lock not reclaimed';end if;
 update public.v4_offchain_channels set price_nano=21000000000 where chat_id=ch;
 if not exists(select 1 from public.v4_offchain_orders where id=next_id and state='invalidated') then raise exception 'Price invalidation failed';end if;
 if exists(select 1 from public.v4_offchain_delivery where chat_id in (ch,ch2)) then raise exception 'Unexpected delivery created';end if;
end $fn$;
rollback;
