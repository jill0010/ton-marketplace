begin;
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,proof_expires_at timestamptz) language sql as $fn$
 select coalesce(nullif(current_setting('p32.wallet',true),''),'0:'||repeat('b',64)),'-239'::text,now()+interval '1 hour'
$fn$;
insert into auth.sessions(id,user_id,not_after) values('10000000-0000-4000-8000-000000000322','10000000-0000-4000-8000-000000000321',now()+interval '1 hour');
set local role service_role;
do $fn$
declare a uuid:='10000000-0000-4000-8000-000000000321'; session uuid:='10000000-0000-4000-8000-000000000322'; v timestamptz:=now(); ch text:='-100999003201'; i uuid; ep uuid; j jsonb; snap jsonb; receipt jsonb; rid uuid;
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
 snap:=j;
 if has_function_privilege('anon','public.v4_offchain_consume_eligibility_review(uuid,uuid,text,timestamptz,uuid)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_issue_eligibility_review(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb,timestamptz)','EXECUTE') or has_table_privilege('authenticated','public.v4_offchain_eligibility_reviews','SELECT') or has_table_privilege('service_role','public.v4_offchain_eligibility_reviews','DELETE') then raise exception 'Review permissions leaked';end if;
 if public.v4_offchain_issue_eligibility_review(a,session,'999003201',v,i,ep,'20000000000',snap,clock_timestamp()-interval '31 seconds') is not null then raise exception 'Old observation accepted';end if;
 if public.v4_offchain_issue_eligibility_review(a,session,'999003201',v,i,ep,'20000000000',snap||'{"fee_bps":999}'::jsonb,clock_timestamp()) is not null then raise exception 'Tampered snapshot accepted';end if;
 receipt:=public.v4_offchain_issue_eligibility_review(a,session,'999003201',v,i,ep,'20000000000',snap,clock_timestamp());
 rid:=(receipt->>'review_id')::uuid;
 if rid is null or receipt->>'may_sign' is distinct from 'false' then raise exception 'Review issue failed';end if;
 if public.v4_offchain_consume_eligibility_review(a,gen_random_uuid(),'999003201',v,rid) then raise exception 'Wrong session consumed review';end if;
 if not public.v4_offchain_consume_eligibility_review(a,session,'999003201',v,rid) then raise exception 'Review consumption failed';end if;
 if public.v4_offchain_consume_eligibility_review(a,session,'999003201',v,rid) then raise exception 'Review replay accepted';end if;
 receipt:=public.v4_offchain_issue_eligibility_review(a,session,'999003201',v,i,ep,'20000000000',snap,clock_timestamp());
 rid:=(receipt->>'review_id')::uuid;
 if rid is null then raise exception 'Second review blocked';end if;
 perform set_config('p32.wallet','0:'||repeat('c',64),true);
 begin
  perform public.v4_offchain_consume_eligibility_review(a,session,'999003201',v,rid);
  raise exception 'Changed wallet accepted' using errcode='ZX001';
 exception when raise_exception then if sqlerrm<>'Verified wallet required' then raise;end if;end;
 perform set_config('p32.wallet','',true);
 update public.v4_telegram_identities set username='renamed' where session_id=session;
 if public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'20000000000') is not null then raise exception 'Changed recipient accepted';end if;
 if public.v4_offchain_consume_eligibility_review(a,session,'999003201',v,rid) then raise exception 'Changed recipient consumed review';end if;
 update public.v4_telegram_identities set username='p32buyer' where session_id=session;
 -- Revoke the actual Auth session, not just the Telegram projection.
 reset role;
 delete from auth.sessions where id=session;
 set local role service_role;
 if public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'20000000000') is not null or public.v4_offchain_consume_eligibility_review(a,session,'999003201',v,rid) then raise exception 'Revoked session accepted';end if;
 reset role;
 insert into auth.sessions(id,user_id,not_after) values(session,a,clock_timestamp()+interval '1 hour');
 set local role service_role;
 update public.v4_offchain_channels set price_nano=21000000000 where chat_id=ch;
 if public.v4_offchain_eligibility_snapshot(a,session,'999003201',v,i,ep,'20000000000') is not null then raise exception 'Changed listing accepted';end if;
 if public.v4_offchain_consume_eligibility_review(a,session,'999003201',v,rid) then raise exception 'Repriced review accepted';end if;
 if exists(select 1 from public.v4_offchain_orders where chat_id=ch) or exists(select 1 from public.v4_offchain_delivery where chat_id=ch) then raise exception 'Eligibility created trade';end if;
end $fn$;
reset role;
rollback;
