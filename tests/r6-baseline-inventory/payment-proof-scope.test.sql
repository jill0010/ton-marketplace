-- Input is the exact original historical P3.4 attempt/review/intent binding,
-- supplied by the guarded runner before any later historical clones.
-- Runner opens the transaction and sets r6.c.original_binding.
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
insert into auth.sessions(id,user_id,not_after) values
 ('f9000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000331',clock_timestamp()+interval '1 hour'),
 ('f9000000-0000-4000-8000-000000000012','f9000000-0000-4000-8000-000000000022',clock_timestamp()+interval '1 hour');
set local role service_role;
do $test$ declare
 a uuid:='10000000-0000-4000-8000-000000000331';b uuid:='f9000000-0000-4000-8000-000000000022';
 sa uuid:='f9000000-0000-4000-8000-000000000011';sb uuid:='f9000000-0000-4000-8000-000000000012';
 ia text:='999003301';ib text:='999009102';va timestamptz;vb timestamptz;
 p text:='offchain-test-v1:'||repeat('7',64);p2 text:='offchain-test-v1:'||repeat('8',64);
 w text:='0:'||repeat('b',64);n bigint;pa public.v4_offchain_payment_attempts%rowtype;res public.v4_offchain_payment_attempt_results%rowtype;j jsonb;
begin
 if not public.r5_oauth_start(a,sa,repeat('P',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,repeat('P',43))) or not public.r5_oauth_finish_profile(a,sa,repeat('P',43),ia,'r6-c-buyer','p33buyer',null,null) then raise exception 'C buyer fixture';end if;
 if not public.r5_oauth_start(b,sb,repeat('Q',43),repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,repeat('Q',43))) or not public.r5_oauth_finish_profile(b,sb,repeat('Q',43),ib,'r6-c-other','r6cother',null,null) then raise exception 'C other fixture';end if;
 select verified_at into strict va from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict vb from public.r5_lookup_live_identity(b,sb);
 if public.v4_offchain_issue_test_wallet_challenge(a,sb,ia,va,p) or public.v4_offchain_issue_test_wallet_challenge(a,sa,ia,va-interval '1 microsecond',p) or public.v4_offchain_issue_test_wallet_challenge(a,sa,ia,va,'invalid') then raise exception 'invalid challenge admitted';end if;
 if not public.v4_offchain_issue_test_wallet_challenge(a,sa,ia,va,p) or public.v4_offchain_issue_test_wallet_challenge(a,sa,ia,va,p) then raise exception 'legacy alias one-shot issuance failed';end if;
 if not exists(select 1 from public.v4_offchain_test_wallet_challenges c where c.payload=p and c.buyer_actor=a and c.buyer_session=sa and c.buyer_id=ia and c.buyer_verified_at=va and c.expires_at=c.issued_at+interval '2 minutes' and c.revoked_at is null) then raise exception 'issued challenge scope mismatch';end if;
 n:=floor(extract(epoch from clock_timestamp()))::bigint;
 if public.v4_offchain_consume_test_wallet_challenge(b,sb,ib,vb,p,w,n) or public.v4_offchain_consume_test_wallet_challenge(a,sa,ia,va-interval '1 microsecond',p,w,n) then raise exception 'foreign/stale proof admitted';end if;
 if not public.v4_offchain_consume_test_wallet_challenge(a,sa,ia,va,p,w,n) or public.v4_offchain_consume_test_wallet_challenge(a,sa,ia,va,p,w,n) or not public.r5_test_wallet_attempt_valid(a,sa,ia,va,p) then raise exception 'existing restricted consume/replay failed';end if;
 if not public.r5_revoke_test_wallet_attempt(a,sa,ia,va,p) or public.r5_test_wallet_attempt_valid(a,sa,ia,va,p) or public.v4_offchain_consume_test_wallet_challenge(a,sa,ia,va,p,w,n) then raise exception 'revoked proof reused';end if;
 select x.* into strict pa from public.v4_offchain_payment_attempts x
 where x.attempt_id=split_part(current_setting('r6.c.original_binding'),':',1)::uuid and x.review_id=split_part(current_setting('r6.c.original_binding'),':',2)::uuid and x.intent_id=split_part(current_setting('r6.c.original_binding'),':',3)::uuid and x.buyer_actor=a and x.buyer_id=ia;
 select * into strict res from public.v4_offchain_payment_attempt_results where attempt_id=pa.attempt_id;
 if res.outcome is distinct from 'wallet_response' or res.wallet_boc is distinct from 'AAAA' then raise exception 'original result fixture drift';end if;
 if public.v4_offchain_record_payment_attempt(b,sb,ib,vb,pa.attempt_id,res.outcome,res.wallet_boc) or public.v4_offchain_record_payment_attempt(a,sb,ia,va,pa.attempt_id,res.outcome,res.wallet_boc) or public.v4_offchain_record_payment_attempt(a,sa,ia,va-interval '1 microsecond',pa.attempt_id,res.outcome,res.wallet_boc) then raise exception 'foreign/stale outcome admitted';end if;
 if not public.v4_offchain_record_payment_attempt(a,sa,ia,va,pa.attempt_id,res.outcome,res.wallet_boc) or public.v4_offchain_record_payment_attempt(a,sa,ia,va,pa.attempt_id,'wallet_rejected',null) then raise exception 'exact outcome idempotency/conflict failed';end if;
 if not exists(select 1 from public.v4_offchain_payment_attempt_results x where x.attempt_id=pa.attempt_id and x.outcome=res.outcome and x.wallet_boc=res.wallet_boc and x.recorded_at=res.recorded_at) then raise exception 'original outcome mutated';end if;
 j:=public.v4_offchain_read_payment_attempt(a,sa,ia,va,pa.intent_id);
 if j->>'attempt_id' is distinct from pa.attempt_id::text or j->>'payment_enabled' is distinct from 'false' or j->>'payment_confirmed' is distinct from 'false' or j->>'may_retry' is distinct from 'false' or j->>'may_broadcast' is distinct from 'false' or j ? 'wallet_boc' then raise exception 'nonpayable outcome projection drift';end if;
 if not public.r5_oauth_logout(a,sa,ia,va) or public.v4_offchain_issue_test_wallet_challenge(a,sa,ia,va,p2) or public.v4_offchain_record_payment_attempt(a,sa,ia,va,pa.attempt_id,res.outcome,res.wallet_boc) then raise exception 'logged-out C action admitted';end if;
 perform set_config('r6.c.other_revision',vb::text,true);
end $test$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f9000000-0000-4000-8000-000000000012';
set local role service_role;
do $expiry$ begin
 if public.v4_offchain_issue_test_wallet_challenge('f9000000-0000-4000-8000-000000000022','f9000000-0000-4000-8000-000000000012','999009102',current_setting('r6.c.other_revision')::timestamptz,'offchain-test-v1:'||repeat('9',64)) then raise exception 'expired native C issue admitted';end if;
end $expiry$;
reset role;
rollback;
select 'PASS R6.2-C legacy proof issuance, existing restricted consume, revocation, exact historical outcome replay, foreign/stale/logout/expiry denials and rollback';
