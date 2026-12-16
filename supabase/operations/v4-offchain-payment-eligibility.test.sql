begin;
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,proof_expires_at timestamptz) language sql as $fn$
 select '0:'||repeat('b',64),'-239'::text,now()+interval '1 hour'
$fn$;
set local role service_role;
do $fn$
declare a uuid:=gen_random_uuid(); session uuid:=gen_random_uuid(); v timestamptz:=now(); ch text:='-100999003201'; i uuid; ep uuid; j jsonb;
begin
 if has_function_privilege('authenticated','public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text)','EXECUTE') or has_function_privilege('anon','public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text)','EXECUTE') then raise exception 'Eligibility exposed';end if;
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at)
 values(session,a,'999003201','p32-buyer','p32buyer',v,v+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
 values(ch,'999003202','p32fixture','P3.2 fixture','listed',20000000000,'0:'||repeat('a',64)) returning purchase_epoch into ep;
 j:=public.v4_offchain_prepare_intent(a,session,'999003201',v,ch,'20000000000','0:'||repeat('b',64),'p32buyer',gen_random_uuid());
 i:=(j->>'id')::uuid;
 if i is null or j->>'purchase_epoch' is distinct from ep::text then raise exception 'Missing intent epoch';end if;
 if public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'20000000000') is not null then raise exception 'Missing registry accepted';end if;
 if public.v4_offchain_register_admission_candidate(ch,-3,repeat('1',64),'0:'||repeat('2',64),repeat('3',64),repeat('4',64))->>'status' is distinct from 'registered' then raise exception 'Registry fixture failed';end if;
 j:=public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'20000000000');
 if j is null or j->>'payment_enabled' is distinct from 'false' or j->>'admission_address' is distinct from '0:'||repeat('2',64) then raise exception 'Snapshot failed';end if;
 if public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,gen_random_uuid(),'20000000000') is not null or public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'21000000000') is not null then raise exception 'Wrong epoch or price accepted';end if;
 update public.v4_telegram_identities set username='renamed' where session_id=session;
 if public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'20000000000') is not null then raise exception 'Changed recipient accepted';end if;
 update public.v4_telegram_identities set username='p32buyer' where session_id=session;
 update public.v4_offchain_channels set price_nano=21000000000 where chat_id=ch;
 if public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'20000000000') is not null then raise exception 'Changed listing accepted';end if;
 if exists(select 1 from public.v4_offchain_orders where chat_id=ch) or exists(select 1 from public.v4_offchain_delivery where chat_id=ch) then raise exception 'Eligibility created trade';end if;
end $fn$;
reset role;
rollback;
