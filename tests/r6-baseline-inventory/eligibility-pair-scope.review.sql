-- REVIEW ONLY: exact installed fingerprints of 0b5f838, no production migration.
begin;
set local search_path=pg_catalog;
do $guard$ declare f text;h text;begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 for f,h in select * from (values ('public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text)','38e75f26906f4f2f29c1207b2eef9a48'),
('public.v4_offchain_issue_eligibility_review(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb,timestamptz)','6ee51492d8b8d1f4eff3632dbc5f19b2'),
('public.v4_offchain_consume_eligibility_review(uuid,uuid,text,timestamptz,uuid)','1de22227b4e9853665896e0fff75103e'),
('public.v4_offchain_bind_signing_job(uuid,uuid,text,timestamptz,uuid,jsonb)','e6d9b93feb9d84ef44108a78228d9a91'),
('public.v4_offchain_claim_signing_job(uuid,jsonb,integer,text)','936d416f10ee7ddba18161e829b5dc2f'),
('public.v4_offchain_claim_payment_attempt(uuid,uuid,text,timestamptz,uuid,jsonb,text)','b3d42c0eb88aa188b83eb5fee5833230'),
('public.v4_offchain_read_payment_fixture(uuid,uuid,text,timestamptz,uuid)','9a28aae7a5fd32123b439a4e90e62643'),
('public.v4_offchain_claim_verified_payment_fixture(uuid,uuid,text,timestamptz,uuid,jsonb,text)','b874c6e38fd341f0e562b9cbd190c680')) v(f,h) loop
 if to_regprocedure(f) is null or md5(pg_get_functiondef(to_regprocedure(f))) is distinct from h then raise exception 'R6 C pair installed source drift %',f;end if;
 end loop;
end $guard$;
-- Only the existing restricted native owner reads identity columns. No new table grants.
-- Discover a candidate without taking a buyer lock, then take both advisory
-- locks in sorted numeric order. Never switch candidate after acquiring them.
create function v4_channel_admin_private.r6_recent_recipient(a uuid,s uuid,i text,r timestamptz,ri text,ru text,expected jsonb)
returns table(session_id uuid,verified_at timestamptz) language plpgsql volatile security definer set search_path='' as $fn$
declare cur record; chosen record; ka bigint; kb bigint; pass integer;
begin
 if a is null or s is null or i is null or r is null or ri is null or ru is null then return;end if;
 for pass in 1..2 loop
  select t.actor,t.session_id,t.verified_at into cur
  from public.v4_telegram_identities t
  where t.telegram_id=ri and t.expires_at>clock_timestamp()
   and t.verified_at between clock_timestamp()-interval '5 minutes' and clock_timestamp()
   and lower(t.username)=ru
   and v4_channel_admin_private.eligibility_session_exists(t.actor,t.session_id,t.telegram_id,t.verified_at)
   and exists(select 1 from v4_channel_admin_private.r5_session_guard g where g.actor=t.actor and g.session_id=t.session_id and g.telegram_id=t.telegram_id and g.revision=t.verified_at and g.closed_at is null)
   and (ri<>i or (t.actor=a and t.session_id=s))
  order by t.verified_at desc,t.session_id limit 1;
  if not found then return;end if;
  if expected is not null and (expected->'recipient_session' is distinct from to_jsonb(cur.session_id) or expected->'recipient_verified_at' is distinct from to_jsonb(cur.verified_at)) then return;end if;
  if exists(select 1 from public.v4_telegram_identities t where t.telegram_id=ri and t.expires_at>clock_timestamp()
   and t.verified_at>=clock_timestamp()-interval '5 minutes' and lower(t.username) is distinct from ru) then return;end if;
  if pass=1 then
   chosen:=cur;
   ka:=pg_catalog.hashtextextended(a::text||':'||s::text,0);
   kb:=pg_catalog.hashtextextended(chosen.actor::text||':'||chosen.session_id::text,0);
   perform pg_catalog.pg_advisory_xact_lock(least(ka,kb));
   if ka<>kb then perform pg_catalog.pg_advisory_xact_lock(greatest(ka,kb));end if;
   if not v4_channel_admin_private.r5_business_identity_live(a,s,i,r)
    or not v4_channel_admin_private.r5_business_identity_live(chosen.actor,chosen.session_id,ri,chosen.verified_at) then return;end if;
  elsif cur.actor is distinct from chosen.actor or cur.session_id is distinct from chosen.session_id or cur.verified_at is distinct from chosen.verified_at then return;
  end if;
 end loop;
 if not v4_channel_admin_private.r5_business_identity_live(a,s,i,r)
  or not v4_channel_admin_private.r5_business_identity_live(chosen.actor,chosen.session_id,ri,chosen.verified_at) then return;end if;
 return query select chosen.session_id,chosen.verified_at;
end $fn$;
alter function v4_channel_admin_private.r6_recent_recipient(uuid,uuid,text,timestamptz,text,text,jsonb) owner to r5_native_owner;
revoke all on function v4_channel_admin_private.r6_recent_recipient(uuid,uuid,text,timestamptz,text,text,jsonb) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.r6_recent_recipient(uuid,uuid,text,timestamptz,text,text,jsonb) to service_role;

create function v4_channel_admin_private.r6_eligibility_snapshot_expected(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_epoch uuid,p_price text,p_expected jsonb
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare i public.v4_offchain_purchase_intents%rowtype; c public.v4_offchain_channels%rowtype;
 r public.v4_offchain_admission_registry%rowtype; j jsonb; recipient record; again public.v4_offchain_purchase_intents%rowtype; wallet_expiry timestamptz; wallet_count bigint;
begin
 if p_epoch is null or p_price is null or p_price !~ '^[1-9][0-9]{0,17}$' then return null;end if;
 select * into i from public.v4_offchain_purchase_intents where id=p_intent and buyer_actor=p_actor and buyer_telegram_id=p_id;
 if not found or i.purchase_epoch is distinct from p_epoch or i.price_nano::text is distinct from p_price or i.recipient_telegram_id is null then return null;end if;
 select * into recipient from v4_channel_admin_private.r6_recent_recipient(p_actor,p_session,p_id,p_verified_at,i.recipient_telegram_id,i.recipient_username,p_expected);
 if not found then return null;end if;
 j:=public.v4_offchain_read_intent(p_actor,p_session,p_id,p_verified_at,p_intent);
 if j is null or j->>'status' is distinct from 'prepared' then return null;end if;
 select count(*),min(w.proof_expires_at) into wallet_count,wallet_expiry from public.get_current_ton_wallet_identity(p_actor) w
 where w.network='-239' and w.proof_expires_at>clock_timestamp() and w.wallet_address=i.buyer_wallet;
 if wallet_count<>1 then return null;end if;
 select * into c from public.v4_offchain_channels where chat_id=i.chat_id;
 if not found or c.state is distinct from 'listed' or c.purchase_epoch is distinct from i.purchase_epoch or c.username is distinct from i.username
 or c.seller_telegram_id is distinct from i.seller_telegram_id or c.payout_wallet is distinct from i.seller_wallet or c.price_nano is distinct from i.price_nano
 or c.chat_type not in ('channel','supergroup') then return null;end if;
 select * into r from public.v4_offchain_admission_registry where chat_id=i.chat_id;
 if not found or r.network_global_id<>-3 then return null;end if;
 -- Reject an intent changed while waiting for native locks.
 select * into again from public.v4_offchain_purchase_intents where id=i.id;
 if not found or again is distinct from i then return null;end if;
 if public.v4_offchain_intent_status(i.id) is distinct from 'prepared' then return null;end if;
 -- Private internal snapshot; never return this object to client.
 return jsonb_build_object('intent_id',i.id,'chat_id',i.chat_id,'chat_type',c.chat_type,'username',i.username,'seller_id',i.seller_telegram_id,
 'seller_wallet',i.seller_wallet,'buyer_id',i.buyer_telegram_id,'buyer_wallet',i.buyer_wallet,
 'buyer_session',p_session,'buyer_verified_at',p_verified_at,'buyer_wallet_expires_at',wallet_expiry,
 'recipient_id',i.recipient_telegram_id,'recipient_username',i.recipient_username,'recipient_verified_at',recipient.verified_at,'recipient_session',recipient.session_id,
 'purchase_epoch',i.purchase_epoch,'price_nano',i.price_nano::text,'reserve_nano',i.reserve_nano::text,'fee_bps',i.fee_bps,'policy_revision',i.policy_revision,
 'expires_at',i.expires_at,'asset_commitment',r.asset_commitment,'admission_address',r.admission_address,'code_hash',r.code_hash,'data_hash',r.data_hash,
 'registry_network',r.network_global_id,'payment_enabled',false,'may_broadcast',false);
end $fn$;
revoke all on function v4_channel_admin_private.r6_eligibility_snapshot_expected(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.r6_eligibility_snapshot_expected(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb) to service_role;
create or replace function public.v4_offchain_eligibility_snapshot(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_epoch uuid,p_price text)
returns jsonb language sql volatile security invoker set search_path='' as $fn$
 select v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,p_intent,p_epoch,p_price,null)
$fn$;

create or replace function public.v4_offchain_issue_eligibility_review(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_intent uuid,p_epoch uuid,p_price text,p_snapshot jsonb,p_observed_at timestamptz
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare current_snapshot jsonb; ts timestamptz; deadline timestamptz; review_id uuid;
begin
 if p_snapshot is null or p_observed_at is null or p_observed_at>clock_timestamp() or p_observed_at<=clock_timestamp()-interval '30 seconds' then return null;end if;
 current_snapshot:=v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,p_intent,p_epoch,p_price,p_snapshot);
 if current_snapshot is null or current_snapshot is distinct from p_snapshot then return null;end if;
 ts:=clock_timestamp();
 deadline:=least(p_observed_at+interval '30 seconds',ts+interval '30 seconds',(current_snapshot->>'expires_at')::timestamptz,(current_snapshot->>'buyer_wallet_expires_at')::timestamptz,(current_snapshot->>'recipient_verified_at')::timestamptz+interval '5 minutes');
 if deadline<=ts then return null;end if;
 insert into public.v4_offchain_eligibility_reviews(intent_id,buyer_actor,buyer_session,buyer_id,buyer_verified_at,purchase_epoch,price_nano,snapshot,observed_at,created_at,expires_at)
 values(p_intent,p_actor,p_session,p_id,p_verified_at,p_epoch,p_price,current_snapshot,p_observed_at,ts,deadline) returning id into review_id;
 return jsonb_build_object('review_id',review_id,'expires_at',deadline,'payment_enabled',false,'may_sign',false,'may_broadcast',false);
end $fn$;

create or replace function public.v4_offchain_consume_eligibility_review(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid
) returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; current_snapshot jsonb; ts timestamptz;
begin
 -- Read immutable review binding before acquiring the ordered pair.
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found or r.consumed_at is not null or r.expires_at<=clock_timestamp() then return false;end if;
 current_snapshot:=v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,r.snapshot);
 if current_snapshot is null or current_snapshot is distinct from r.snapshot then return false;end if;
 -- Pair is now locked. Lock the review and revalidate the SAME pair.
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at for update;
 if not found or r.consumed_at is not null or r.expires_at<=clock_timestamp() then return false;end if;
 current_snapshot:=v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,r.snapshot);
 if current_snapshot is null or current_snapshot is distinct from r.snapshot then return false;end if;
 ts:=clock_timestamp();
 if r.expires_at<=ts then return false;end if;
 update public.v4_offchain_eligibility_reviews set consumed_at=ts where id=r.id and consumed_at is null;
 return found;
end $fn$;

create or replace function public.v4_offchain_bind_signing_job(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid,p_request jsonb
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; current_snapshot jsonb; ts timestamptz; k text;
begin
 if p_request is null or jsonb_typeof(p_request)<>'object' then return null;end if;
 if p_request - array['networkGlobalId','reviewId','reviewHash','quoteHash','termsHash','anchorHash','payUntil'] <> '{}'::jsonb
 or p_request->'networkGlobalId' is distinct from '-3'::jsonb or p_request->>'reviewId' is distinct from p_review::text
 or jsonb_typeof(p_request->'payUntil') is distinct from 'number'
 or coalesce(p_request->>'payUntil','') !~ '^[1-9][0-9]{0,12}$' then return null;end if;
 foreach k in array array['reviewHash','quoteHash','termsHash','anchorHash'] loop
  if jsonb_typeof(p_request->k) is distinct from 'string' or coalesce(p_request->>k,'') !~ '^[0-9a-f]{64}$' or p_request->>k=repeat('0',64) then return null;end if;
 end loop;
 -- Read immutable review binding before acquiring the ordered pair.
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found or r.consumed_at is not null or r.expires_at<=clock_timestamp() then return null;end if;
 current_snapshot:=v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,r.snapshot);
 if current_snapshot is null or current_snapshot is distinct from r.snapshot then return null;end if;
 -- Pair is now locked. Lock the review and revalidate the SAME pair.
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at for update;
 if not found or r.consumed_at is not null or r.expires_at<=clock_timestamp() then return null;end if;
 if (p_request->>'payUntil')::numeric<>floor(extract(epoch from r.expires_at)) then return null;end if;
 current_snapshot:=v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,r.snapshot);
 if current_snapshot is null or current_snapshot is distinct from r.snapshot then return null;end if;
 ts:=clock_timestamp();
 if floor(extract(epoch from ts)) >= (p_request->>'payUntil')::numeric then return null;end if;
 -- Insert job and consume review atomically; exception rolls both back.
 insert into public.v4_offchain_signing_jobs(review_id,request,snapshot,consumed_at,expires_at)
 values(r.id,p_request,r.snapshot,ts,to_timestamp((p_request->>'payUntil')::double precision));
 update public.v4_offchain_eligibility_reviews set consumed_at=ts where id=r.id and consumed_at is null;
 if not found then raise exception 'Review consumption race';end if;
 return jsonb_build_object('review_id',r.id,'request',p_request,'snapshot',r.snapshot,'consumed_at',ts,'expires_at',to_timestamp((p_request->>'payUntil')::double precision),'payment_enabled',false,'may_sign',false,'may_broadcast',false);
end $fn$;

create or replace function public.v4_offchain_claim_signing_job(
 p_review uuid,p_request jsonb,p_index integer,p_evidence text
) returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
declare j public.v4_offchain_signing_jobs%rowtype; r public.v4_offchain_eligibility_reviews%rowtype; s jsonb; ts timestamptz;
begin
 if p_index is null or p_index not between 0 and 2 or p_evidence is null or p_evidence !~ '^[0-9a-f]{64}$' or p_evidence=repeat('0',64) then return false;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=p_review;
 if not found or j.request is distinct from p_request or j.expires_at<=clock_timestamp() then return false;end if;
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review;
 if not found or r.consumed_at is distinct from j.consumed_at or r.snapshot is distinct from j.snapshot then return false;end if;
 s:=v4_channel_admin_private.r6_eligibility_snapshot_expected(r.buyer_actor,r.buyer_session,r.buyer_id,r.buyer_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,r.snapshot);
 if s is null or s is distinct from j.snapshot then return false;end if;
 ts:=clock_timestamp();if ts>=j.expires_at then return false;end if;
 insert into public.v4_offchain_signer_claims values(p_review,p_index,p_evidence,ts) on conflict do nothing;
 return found;
end $fn$;

create or replace function public.v4_offchain_claim_payment_attempt(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid,p_request jsonb,p_body_hash text
) returns uuid language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; j public.v4_offchain_signing_jobs%rowtype; s jsonb; aid uuid; ts timestamptz;
begin
 if p_body_hash is null or p_body_hash !~ '^[0-9a-f]{64}$' or p_body_hash=repeat('0',64) then return null;end if;
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found or r.consumed_at is null then return null;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=p_review;
 if not found or j.request is distinct from p_request or j.request->'networkGlobalId' is distinct from '-3'::jsonb or j.consumed_at is distinct from r.consumed_at or j.snapshot is distinct from r.snapshot or j.expires_at<=clock_timestamp() then return null;end if;
 if (select count(*) from public.v4_offchain_signer_claims where review_id=p_review)<>3 then return null;end if;
 s:=v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,r.snapshot);
 if s is null or s is distinct from j.snapshot then return null;end if;
 -- Both native guards are held by the snapshot. Revocation uses the same
 -- guard row, so no proof check may be bypassed via this direct service RPC.
 if not exists(select 1 from public.v4_offchain_test_wallet_proofs p join public.v4_offchain_test_wallet_challenges c using(payload)
 where c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at
 and c.revoked_at is null and p.wallet=r.snapshot->>'buyer_wallet' and p.expires_at>=r.expires_at and p.expires_at>clock_timestamp()
 and public.r5_test_wallet_attempt_valid(p_actor,p_session,p_id,p_verified_at,c.payload)) then return null;end if;
 ts:=clock_timestamp();if ts>=j.expires_at then return null;end if;
 insert into public.v4_offchain_payment_attempts(review_id,intent_id,buyer_actor,buyer_id,body_hash,claimed_at)
 values(p_review,r.intent_id,p_actor,p_id,p_body_hash,ts) on conflict do nothing returning attempt_id into aid;
 return aid;
end $fn$;

create or replace function public.v4_offchain_read_payment_fixture(
 p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid
) returns jsonb language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype; j public.v4_offchain_signing_jobs%rowtype; a jsonb; s jsonb;
begin
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found or r.consumed_at is null then return null;end if;
 select * into j from public.v4_offchain_signing_jobs where review_id=p_review;
 if not found or j.request->'networkGlobalId' is distinct from '-3'::jsonb or j.expires_at<=clock_timestamp() or j.consumed_at is distinct from r.consumed_at or j.snapshot is distinct from r.snapshot then return null;end if;
 if (select count(*) from public.v4_offchain_signer_claims where review_id=p_review)<>3 then return null;end if;
 s:=v4_channel_admin_private.r6_eligibility_snapshot_expected(p_actor,p_session,p_id,p_verified_at,r.intent_id,r.purchase_epoch,r.price_nano,r.snapshot);
 if s is null or s is distinct from j.snapshot then return null;end if;
 select artifact into a from public.v4_offchain_payment_fixture_artifacts where review_id=p_review;
 if not found or j.expires_at<=clock_timestamp() then return null;end if;
 if a->'evidenceHashes' is distinct from (select jsonb_agg(evidence_hash order by signer_index) from public.v4_offchain_signer_claims where review_id=p_review) then return null;end if;
 return jsonb_build_object('request',j.request,'snapshot',j.snapshot,'artifact',a);
end $fn$;

create or replace function public.v4_offchain_claim_verified_payment_fixture(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_review uuid,p_request jsonb,p_body_hash text)
returns uuid language plpgsql volatile security invoker set search_path='' as $fn$
declare r public.v4_offchain_eligibility_reviews%rowtype;
begin
 select * into r from public.v4_offchain_eligibility_reviews where id=p_review and buyer_actor=p_actor and buyer_session=p_session and buyer_id=p_id and buyer_verified_at=p_verified_at;
 if not found then return null;end if;
 if not exists(select 1 from public.v4_offchain_payment_fixture_artifacts a where a.review_id=p_review and a.artifact->>'bodyHash'=p_body_hash and a.artifact->'evidenceHashes'=(select jsonb_agg(evidence_hash order by signer_index) from public.v4_offchain_signer_claims where review_id=p_review)) then return null;end if;
 if not exists(select 1 from public.v4_offchain_test_wallet_proofs p join public.v4_offchain_test_wallet_challenges c using(payload)
 where c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at and c.revoked_at is null and p.wallet=r.snapshot->>'buyer_wallet' and p.expires_at>=r.expires_at and p.expires_at>clock_timestamp()) then return null;end if;
 return public.v4_offchain_claim_payment_attempt(p_actor,p_session,p_id,p_verified_at,p_review,p_request,p_body_hash);
end $fn$;
do $acl$ declare f text;r text;begin
 foreach f in array array['public.v4_offchain_eligibility_snapshot(uuid,uuid,text,timestamptz,uuid,uuid,text)','public.v4_offchain_issue_eligibility_review(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb,timestamptz)','public.v4_offchain_consume_eligibility_review(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_bind_signing_job(uuid,uuid,text,timestamptz,uuid,jsonb)','public.v4_offchain_claim_signing_job(uuid,jsonb,integer,text)','public.v4_offchain_claim_payment_attempt(uuid,uuid,text,timestamptz,uuid,jsonb,text)','public.v4_offchain_read_payment_fixture(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_claim_verified_payment_fixture(uuid,uuid,text,timestamptz,uuid,jsonb,text)','v4_channel_admin_private.r6_recent_recipient(uuid,uuid,text,timestamptz,text,text,jsonb)','v4_channel_admin_private.r6_eligibility_snapshot_expected(uuid,uuid,text,timestamptz,uuid,uuid,text,jsonb)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'R6 C pair ACL mismatch % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure(f) and p.proconfig @> array['search_path=""'] and ((p.proname='r6_recent_recipient' and p.prosecdef and o.rolname='r5_native_owner' and not(o.rolcanlogin or o.rolsuper or o.rolbypassrls)) or (p.proname<>'r6_recent_recipient' and not p.prosecdef and o.rolname='r5_lab'))) then raise exception 'R6 C pair owner/mode drift %',f;end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or x.is_grantable)) then raise exception 'R6 C pair unsafe grant %',f;end if;
 end loop;
 if has_any_column_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'R6 C identity table reopened';end if;
end $acl$;
commit;
