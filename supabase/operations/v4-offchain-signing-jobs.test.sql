-- Disposable CI only. Stable wallet fixture across separate transactions.
begin;
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,proof_expires_at timestamptz) language sql as $fn$
 select '0:'||repeat('b',64),'-239'::text,max(t.expires_at) from public.v4_telegram_identities t where t.actor=$1
$fn$;
insert into auth.sessions(id,user_id,not_after) values('10000000-0000-4000-8000-000000000332','10000000-0000-4000-8000-000000000331',now()+interval '1 hour');
set local role service_role;
do $fn$
declare a uuid:='10000000-0000-4000-8000-000000000331'; ss uuid:='10000000-0000-4000-8000-000000000332'; v timestamptz:=now(); ch text:='-100999003301'; i uuid; ep uuid; s jsonb; r jsonb; q jsonb; j jsonb; rid uuid;
begin
 if has_function_privilege('anon','public.v4_offchain_bind_signing_job(uuid,uuid,text,timestamptz,uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_claim_signing_job(uuid,jsonb,integer,text)','EXECUTE') or has_table_privilege('service_role','public.v4_offchain_signing_jobs','UPDATE') or has_table_privilege('service_role','public.v4_offchain_signer_claims','DELETE') then raise exception 'Signing permissions leaked';end if;
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at) values(ss,a,'999003301','p33-buyer','p33buyer',v,v+interval '1 hour');
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet) values(ch,'999003302','p33fixture','P3.3 fixture','listed',20000000000,'0:'||repeat('a',64)) returning purchase_epoch into ep;
 i:=(public.v4_offchain_prepare_intent(a,ss,'999003301',v,ch,'20000000000','0:'||repeat('b',64),'p33buyer',gen_random_uuid())->>'id')::uuid;
 if public.v4_offchain_register_admission_candidate(ch,-3,repeat('5',64),'0:'||repeat('6',64),repeat('7',64),repeat('8',64))->>'status' is distinct from 'registered' then raise exception 'Registry fixture failed';end if;
 s:=public.v4_offchain_eligibility_snapshot(a,ss,'999003301',v,i,ep,'20000000000');
 r:=public.v4_offchain_issue_eligibility_review(a,ss,'999003301',v,i,ep,'20000000000',s,clock_timestamp());
 rid:=(r->>'review_id')::uuid;
 q:=jsonb_build_object('networkGlobalId',-3,'reviewId',rid,'reviewHash',repeat('1',64),'quoteHash',repeat('2',64),'termsHash',repeat('3',64),'anchorHash',repeat('4',64),'payUntil',floor(extract(epoch from (r->>'expires_at')::timestamptz)));
 if public.v4_offchain_bind_signing_job(a,gen_random_uuid(),'999003301',v,rid,q) is not null or public.v4_offchain_bind_signing_job(a,ss,'999003301',v,rid,q||'{"networkGlobalId":-239}'::jsonb) is not null then raise exception 'Invalid job bound';end if;
 j:=public.v4_offchain_bind_signing_job(a,ss,'999003301',v,rid,q);
 if j is null or j->>'may_sign' is distinct from 'false' or (select consumed_at from public.v4_offchain_eligibility_reviews where id=rid) is null then raise exception 'Atomic job binding failed';end if;
 if public.v4_offchain_bind_signing_job(a,ss,'999003301',v,rid,q) is not null or public.v4_offchain_consume_eligibility_review(a,ss,'999003301',v,rid) then raise exception 'Review reused';end if;
 if public.v4_offchain_claim_signing_job(rid,q||jsonb_build_object('quoteHash',repeat('9',64)),0,repeat('a',64)) then raise exception 'Tampered job accepted';end if;
 if not public.v4_offchain_claim_signing_job(rid,q,0,repeat('a',64)) or public.v4_offchain_claim_signing_job(rid,q,0,repeat('b',64)) then raise exception 'Signer claim replay guard failed';end if;
 -- Leave two signer slots available for cross-session race.
 if exists(select 1 from public.v4_offchain_orders where chat_id=ch) or exists(select 1 from public.v4_offchain_delivery where chat_id=ch) then raise exception 'Signing created trade';end if;
 -- Separate fresh unconsumed review for a real concurrent binding race.
 r:=public.v4_offchain_issue_eligibility_review(a,ss,'999003301',v,i,ep,'20000000000',s,clock_timestamp());
 if r is null then raise exception 'Second nonexclusive review failed';end if;
end $fn$;
reset role;
commit;
