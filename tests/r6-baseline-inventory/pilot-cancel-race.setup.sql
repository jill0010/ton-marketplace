-- Committed fixtures ONLY inside a force-dropped clone of the assembled lab.
-- No admission/funding RPC, transaction, chain proof, real wallet or notice send.
begin;
do $guard$ begin
 if current_database()<>'r6_b_pilot_race_lab' or current_user<>'r5_lab' then raise exception 'not disposable B race clone';end if;
end $guard$;
insert into auth.sessions(id,user_id,not_after) values
 ('f8000000-0000-4000-8000-000000000011','f8000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour'),
 ('f8000000-0000-4000-8000-000000000012','f8000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour');
set local role service_role;
do $login$ declare a uuid:='f8000000-0000-4000-8000-000000000021';s uuid;st text; n integer;begin
 for n in 11..12 loop
  s:=('f8000000-0000-4000-8000-0000000000'||n)::uuid;
  st:=repeat(case when n=11 then 'M' else 'N' end,43);
  if not public.r5_oauth_start(a,s,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,s,st)) or not public.r5_oauth_finish_profile(a,s,st,'999008101','r6-race-buyer','r6racebuyer','Synthetic',null) then raise exception 'race OAuth fixture %',n;end if;
 end loop;
end $login$;
reset role;
-- Stress the historical daily quota with owner-inserted synthetic old ledger
-- rows, not new reservations, pilot locks or payment admissions through RPCs.
do $fixture$ declare n integer; ch text; o uuid; w text; h text; t timestamptz:=clock_timestamp();begin
 for n in 1..14 loop
  ch:='-100999008'||lpad(n::text,3,'0');
  o:=('f8000000-0000-4000-8000-'||lpad((100+n)::text,12,'0'))::uuid;
  h:=lpad(to_hex(n),64,'0');w:='0:'||h;
  insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state) values(ch,'999008102','r6race'||n,'Synthetic quota fixture','draft');
  if n<>14 then
   insert into public.v4_offchain_testnet_pilot(chat_id,seller_id,buyer_id,recipient_id,recipient_username,seller_wallet,buyer_wallet,price_nano) values(ch,'999008102','999008101','999008101','r6racebuyer','0:'||repeat('a',64),'0:'||repeat('b',64),10000000);
  end if;
  insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,recipient_telegram_id,price_nano,state,created_at,expires_at,ended_at)
  values(o,gen_random_uuid(),ch,'r6race'||n,'999008102','999008101','0:'||repeat('b',64),'0:'||repeat('a',64),'r6racebuyer','999008101',10000000,'pilot_locked',t-interval '26 hours',t-interval '26 hours',t-interval '26 hours');
  update public.v4_offchain_testnet_pilot set order_id=o where chat_id=ch;
  insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state,cancellation_requested_at,cancellation_source)
  values(o,ch,-3,w,h,md5(h)||md5(h),t-interval '25 hours',case when n<=10 then 'cancel_review' else 'awaiting_delivery' end,case when n<=10 then t else null end,case when n<=9 then 'buyer' when n=10 then 'timeout' else null end);
 end loop;
end $fixture$;
commit;
select 'PASS R6 B isolated pilot/quota fixture: nine buyer requests, one timeout, four review candidates';
