-- Synthetic dual identity chain only; no signer key, wallet signing or transaction.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
-- Same rollback-only canonical-shaped helper adaptation as accepted B test.
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,verified_at timestamptz,proof_expires_at timestamptz)
language sql stable security invoker set search_path='' as $fn$
 select w.raw_address,w.network,null::timestamptz,s.proof_expires_at
 from private.wallet_identity_sessions s join private.wallet_identities w on w.id=s.wallet_identity_id where s.auth_user_id=$1
$fn$;
insert into auth.sessions(id,user_id,not_after) values
 ('fa000000-0000-4000-8000-000000000011','fa000000-0000-4000-8000-000000000021',clock_timestamp()+interval '1 hour'),
 ('fa000000-0000-4000-8000-000000000012','fa000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 hour');
insert into public.v4_spot_rate_cache(id,rate_micros,observed_at_epoch) values(1,2000000,floor(extract(epoch from clock_timestamp()))::bigint);
set local role service_role;
do $test$ declare
 a uuid:='fa000000-0000-4000-8000-000000000021';b uuid:='fa000000-0000-4000-8000-000000000022';
 sa uuid:='fa000000-0000-4000-8000-000000000011';sb uuid:='fa000000-0000-4000-8000-000000000012';
 ia text:='999010101';ib text:='999010102';va timestamptz;vb timestamptz;
 ch text:='-100999010101'; ep uuid; intent uuid; rid uuid; rid2 uuid; w uuid:=gen_random_uuid();wa text:='0:'||repeat('9',64);sw text:='0:'||repeat('a',64);
 snap jsonb;j jsonb; receipt jsonb;q jsonb;pa uuid; p text:='offchain-test-v1:'||repeat('3',64);p2 text:='offchain-test-v1:'||repeat('4',64); n bigint;
begin
 insert into private.wallet_identities(id,network,raw_address) values(w,'-239',wa);
 insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_expires_at) values(a,w,clock_timestamp()+interval '1 hour');
 if not public.r5_oauth_start(a,sa,repeat('R',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,repeat('R',43))) or not public.r5_oauth_finish_profile(a,sa,repeat('R',43),ia,'r6-pair-buyer','r6pairbuyer',null,null) then raise exception 'C pair buyer fixture';end if;
 if not public.r5_oauth_start(b,sb,repeat('S',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,repeat('S',43))) or not public.r5_oauth_finish_profile(b,sb,repeat('S',43),ib,'r6-pair-recipient','r6pairrecipient',null,null) then raise exception 'C pair recipient fixture';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet) values(ch,'999010103','r6pairfixture','Synthetic eligibility','listed',20000000000,sw) returning purchase_epoch into ep;
 intent:=(public.v4_offchain_prepare_intent(a,sa,ia,va,ch,'20000000000',wa,'r6pairrecipient',gen_random_uuid())->>'id')::uuid;
 if not public.v4_offchain_issue_intent_code(a,sa,ia,va,intent,repeat('9',64)) or not public.v4_offchain_confirm_intent_recipient(b,sb,ib,vb,repeat('9',64)) then raise exception 'C pair confirm failed';end if;
 if public.v4_offchain_eligibility_snapshot(a,sa,ia,va,intent,ep,'20000000000') is not null then raise exception 'missing registry accepted';end if;
 if public.v4_offchain_register_admission_candidate(ch,-3,repeat('9',64),'0:'||repeat('7',64),repeat('b',64),repeat('c',64))->>'status' is distinct from 'registered' then raise exception 'pair registry fixture';end if;
 snap:=public.v4_offchain_eligibility_snapshot(a,sa,ia,va,intent,ep,'20000000000');
 if snap is null or snap->>'recipient_session' is distinct from sb::text or (snap->>'recipient_verified_at')::timestamptz is distinct from vb or snap->>'buyer_session' is distinct from sa::text or snap->>'payment_enabled' is distinct from 'false' or snap->>'may_broadcast' is distinct from 'false' then raise exception 'dual identity snapshot mismatch';end if;
 if public.v4_offchain_eligibility_snapshot(a,sa,ia,va-interval '1 microsecond',intent,ep,'20000000000') is not null or public.v4_offchain_eligibility_snapshot(b,sb,ib,vb,intent,ep,'20000000000') is not null or public.v4_offchain_eligibility_snapshot(a,sa,ia,va,intent,gen_random_uuid(),'20000000000') is not null or public.v4_offchain_eligibility_snapshot(a,sa,ia,va,intent,ep,'21000000000') is not null then raise exception 'invalid pair scope/epoch/price accepted';end if;
 if public.v4_offchain_issue_eligibility_review(a,sa,ia,va,intent,ep,'20000000000',snap||jsonb_build_object('recipient_session',sa),clock_timestamp()) is not null or public.v4_offchain_issue_eligibility_review(a,sa,ia,va,intent,ep,'20000000000',snap,clock_timestamp()-interval '31 seconds') is not null then raise exception 'tampered or old review accepted';end if;
 receipt:=public.v4_offchain_issue_eligibility_review(a,sa,ia,va,intent,ep,'20000000000',snap,clock_timestamp());rid:=(receipt->>'review_id')::uuid;
 if rid is null or receipt->>'may_sign' is distinct from 'false' or public.v4_offchain_consume_eligibility_review(a,sb,ia,va,rid) or not public.v4_offchain_consume_eligibility_review(a,sa,ia,va,rid) or public.v4_offchain_consume_eligibility_review(a,sa,ia,va,rid) then raise exception 'pair review one-shot failed';end if;
 receipt:=public.v4_offchain_issue_eligibility_review(a,sa,ia,va,intent,ep,'20000000000',snap,clock_timestamp());rid2:=(receipt->>'review_id')::uuid;
 q:=jsonb_build_object('networkGlobalId',-3,'reviewId',rid2,'reviewHash',repeat('1',64),'quoteHash',repeat('2',64),'termsHash',repeat('3',64),'anchorHash',repeat('4',64),'payUntil',floor(extract(epoch from (receipt->>'expires_at')::timestamptz)));
 j:=public.v4_offchain_bind_signing_job(a,sa,ia,va,rid2,q);
 if j is null or j->>'may_sign' is distinct from 'false' or j->>'payment_enabled' is distinct from 'false' or public.v4_offchain_bind_signing_job(a,sa,ia,va,rid2,q) is not null then raise exception 'pair signing fixture bind failed';end if;
 -- Append synthetic audit digests only. No signatures or actual signer calls.
 for k in 0..2 loop
  if not public.v4_offchain_claim_signing_job(rid2,q,k,repeat('e',64)) then raise exception 'synthetic digest claim failed';end if;
 end loop;
 if not public.v4_offchain_provision_payment_fixture(rid2,q,jsonb_build_object('fixtureOnly',true,'bodyHash',repeat('d',64),'evidenceHashes',jsonb_build_array(repeat('e',64),repeat('e',64),repeat('e',64)))) then raise exception 'fixture artifact setup failed';end if;
 if public.v4_offchain_read_payment_fixture(a,sa,ia,va,rid2)->'artifact'->'fixtureOnly' is distinct from 'true'::jsonb then raise exception 'pair fixture read failed';end if;
 if public.v4_offchain_claim_payment_attempt(a,sa,ia,va,rid2,q,repeat('d',64)) is not null or public.v4_offchain_claim_verified_payment_fixture(a,sa,ia,va,rid2,q,repeat('d',64)) is not null then raise exception 'proofless attempt accepted';end if;
 n:=floor(extract(epoch from clock_timestamp()))::bigint;
 if not public.v4_offchain_issue_test_wallet_challenge(a,sa,ia,va,p) or not public.v4_offchain_consume_test_wallet_challenge(a,sa,ia,va,p,wa,n) or not public.r5_revoke_test_wallet_attempt(a,sa,ia,va,p) then raise exception 'revoked proof fixture setup';end if;
 if public.v4_offchain_claim_payment_attempt(a,sa,ia,va,rid2,q,repeat('d',64)) is not null or public.v4_offchain_claim_verified_payment_fixture(a,sa,ia,va,rid2,q,repeat('d',64)) is not null then raise exception 'revoked proof attempt accepted';end if;
 if not public.v4_offchain_issue_test_wallet_challenge(a,sa,ia,va,p2) or not public.v4_offchain_consume_test_wallet_challenge(a,sa,ia,va,p2,wa,n) then raise exception 'fresh proof fixture failed';end if;
 pa:=public.v4_offchain_claim_verified_payment_fixture(a,sa,ia,va,rid2,q,repeat('d',64));
 if pa is null or public.v4_offchain_claim_payment_attempt(a,sa,ia,va,rid2,q,repeat('d',64)) is not null then raise exception 'single synthetic attempt failed';end if;
 j:=public.v4_offchain_read_payment_attempt(a,sa,ia,va,intent);
 if j->>'attempt_id' is distinct from pa::text or j->>'may_retry' is distinct from 'false' or j->>'payment_confirmed' is distinct from 'false' or j->>'may_broadcast' is distinct from 'false' then raise exception 'synthetic attempt projection unsafe';end if;
 if not public.r5_oauth_logout(b,sb,ib,vb) or public.v4_offchain_eligibility_snapshot(a,sa,ia,va,intent,ep,'20000000000') is not null or public.v4_offchain_read_payment_fixture(a,sa,ia,va,rid2) is not null then raise exception 'revoked recipient still eligible';end if;
 if exists(select 1 from public.v4_offchain_orders where chat_id=ch) or exists(select 1 from public.v4_offchain_delivery where chat_id=ch) then raise exception 'eligibility created trade';end if;
end $test$;
reset role;
rollback;
select 'PASS R6.2-C dual identity eligibility, exact review, synthetic digest/fixture chain, proofless/revoked direct and indirect denial, single nonpayable attempt, recipient logout, rollback';
