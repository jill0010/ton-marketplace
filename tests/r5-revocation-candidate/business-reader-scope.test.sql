-- Synthetic records from original historical races, no new financial attempt.
begin;
-- Supplied only by the disposable CI runner after the original P3.4 race.
-- Missing or invalid variables fail closed; no fallback to a copied hash.
select set_config('r5.original_p34_binding', :'r5_original_p34_binding', true) as original_p34_binding
\gset
insert into auth.sessions(id,user_id,not_after) values
 ('f4000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000241',clock_timestamp()+interval '1 hour'),
 ('f4000000-0000-4000-8000-000000000012','10000000-0000-4000-8000-000000000242',clock_timestamp()+interval '1 hour'),
 ('f4000000-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000000331',clock_timestamp()+interval '1 hour');
do $acl$ declare f text;r text;begin
 foreach f in array array['public.v4_offchain_read_intent(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_read_payment_attempt(uuid,uuid,text,timestamptz,uuid)','public.v4_offchain_list_payment_attempts(uuid,uuid,text,timestamptz,text)','v4_channel_admin_private.r5_business_identity_live(uuid,uuid,text,timestamptz)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'business reader ACL % %',f,r;end if;
  end loop;
 end loop;
 if has_any_column_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') or has_any_column_privilege('service_role','public.v4_telegram_login_challenges','SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'direct identity permissions reopened';end if;
 if not exists(select 1 from pg_proc p join pg_roles r on p.proowner=r.oid where p.oid='v4_channel_admin_private.r5_business_identity_live(uuid,uuid,text,timestamptz)'::regprocedure and p.prosecdef and p.proconfig @> array['search_path=""'] and r.rolname='r5_native_owner' and not r.rolcanlogin and not r.rolbypassrls) then raise exception 'unsafe business identity owner';end if;
end $acl$;
-- Use the existing two-buyer race and P3.4 fixture attempt, not fake success.
set local role service_role;
do $read$
declare a uuid:='10000000-0000-4000-8000-000000000241'; b uuid:='10000000-0000-4000-8000-000000000242'; c uuid:='10000000-0000-4000-8000-000000000331';
 sa uuid:='f4000000-0000-4000-8000-000000000011'; sb uuid:='f4000000-0000-4000-8000-000000000012'; sc uuid:='f4000000-0000-4000-8000-000000000013';
 ra timestamptz;rb timestamptz;rc timestamptz;ia uuid;ib uuid;pa public.v4_offchain_payment_attempts%rowtype; j jsonb; expected_ids jsonb; actual_ids jsonb;st text;
begin
 st:=repeat('A',43);
 if not public.r5_oauth_start(a,sa,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(a,sa,st)) or not public.r5_oauth_finish_profile(a,sa,st,'999002041','fixture-r5-a','p22parallel_a',null,null) then raise exception 'buyer A OAuth';end if;
 st:=repeat('D',43);
 if not public.r5_oauth_start(b,sb,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(b,sb,st)) or not public.r5_oauth_finish_profile(b,sb,st,'999002042','fixture-r5-b','p22parallel_b',null,null) then raise exception 'buyer B OAuth';end if;
 st:=repeat('E',43);
 if not public.r5_oauth_start(c,sc,st,repeat('B',43),repeat('C',43)) or not exists(select 1 from public.r5_oauth_claim(c,sc,st)) or not public.r5_oauth_finish_profile(c,sc,st,'999003301','fixture-r5-c','p33buyer',null,null) then raise exception 'payment buyer OAuth';end if;
 select verified_at into strict ra from public.r5_lookup_live_identity(a,sa);
 select verified_at into strict rb from public.r5_lookup_live_identity(b,sb);
 select verified_at into strict rc from public.r5_lookup_live_identity(c,sc);
 select id into strict ia from public.v4_offchain_purchase_intents where buyer_actor=a and chat_id='-100999002041';
 select id into strict ib from public.v4_offchain_purchase_intents where buyer_actor=b and chat_id='-100999002041';
 j:=public.v4_offchain_read_intent(a,sa,'999002041',ra,ia);
 if j->>'id' is distinct from ia::text or j->>'payment_enabled' is distinct from 'false' or j->>'may_broadcast' is distinct from 'false' or j ? 'buyer_wallet' then raise exception 'own intent projection';end if;
 if public.v4_offchain_read_intent(a,sa,'999002041',ra,ib) is not null or public.v4_offchain_read_intent(b,sb,'999002042',rb,ia) is not null then raise exception 'cross buyer intent leak';end if;
 begin perform public.v4_offchain_read_intent(a,sa,'999002041',ra-interval '1 microsecond',ia);raise exception 'stale intent allowed';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_read_intent(a,sb,'999002041',ra,ia);raise exception 'foreign session allowed';exception when insufficient_privilege then null;end;
 -- Later P3.5 races copy quoteHash as well as the buyer identity.
 -- Match all three immutable primary keys captured before any copies exist.
 -- Keep STRICT so missing/duplicate evidence fails, not an arbitrary LIMIT 1.
 select p.* into strict pa from public.v4_offchain_payment_attempts p
 join public.v4_offchain_signing_jobs sj on sj.review_id=p.review_id
 join public.v4_offchain_purchase_intents pi on pi.id=p.intent_id
 where p.buyer_actor=c and p.buyer_id='999003301'
 and pi.buyer_actor=c and pi.buyer_telegram_id='999003301' and pi.chat_id='-100999003301'
 and sj.request->>'quoteHash'=repeat('d',64)
 and p.attempt_id=split_part(current_setting('r5.original_p34_binding'),':',1)::uuid
 and p.review_id=split_part(current_setting('r5.original_p34_binding'),':',2)::uuid
 and p.intent_id=split_part(current_setting('r5.original_p34_binding'),':',3)::uuid
 and sj.request->>'reviewId'=p.review_id::text
 and sj.snapshot->>'intent_id'=p.intent_id::text;
 j:=public.v4_offchain_read_payment_attempt(c,sc,'999003301',rc,pa.intent_id);
 if j->>'attempt_id' is distinct from pa.attempt_id::text or j->>'payment_confirmed' is distinct from 'false' or j->>'may_retry' is distinct from 'false' or j->>'may_broadcast' is distinct from 'false' or j ? 'wallet_boc' then raise exception 'own attempt projection';end if;
 j:=public.v4_offchain_list_payment_attempts(c,sc,'999003301',rc,'-100999003301');
 -- Assert every returned ID, exact order, limit, and nonpayable projection.
 select coalesce(jsonb_agg(q.attempt_id order by q.claimed_at desc,q.attempt_id),'[]'::jsonb) into expected_ids
 from (select p.attempt_id,p.claimed_at from public.v4_offchain_payment_attempts p
 join public.v4_offchain_purchase_intents pi on pi.id=p.intent_id
 where p.buyer_actor=c and p.buyer_id='999003301' and pi.buyer_actor=c and pi.buyer_telegram_id='999003301' and pi.chat_id='-100999003301'
 order by p.claimed_at desc,p.attempt_id limit 21) q;
 if jsonb_typeof(j) is distinct from 'array' then raise exception 'own attempt list shape';end if;
 select coalesce(jsonb_agg(x.item->>'attempt_id' order by x.ord),'[]'::jsonb) into actual_ids from jsonb_array_elements(j) with ordinality x(item,ord);
 if actual_ids is distinct from expected_ids or not (actual_ids @> jsonb_build_array(pa.attempt_id::text))
 or exists(select 1 from jsonb_array_elements(j) x(item) where x.item ? 'wallet_boc'
 or x.item->>'payment_confirmed' is distinct from 'false' or x.item->>'payment_enabled' is distinct from 'false'
 or x.item->>'may_retry' is distinct from 'false' or x.item->>'may_broadcast' is distinct from 'false')
 then raise exception 'own attempt list';end if;
 if public.v4_offchain_read_payment_attempt(a,sa,'999002041',ra,pa.intent_id) is not null or public.v4_offchain_list_payment_attempts(a,sa,'999002041',ra,'-100999003301') is distinct from '[]'::jsonb or public.v4_offchain_read_payment_attempt(c,sc,'999003301',rc-interval '1 microsecond',pa.intent_id) is not null then raise exception 'foreign or stale attempt leak';end if;
 if not public.r5_oauth_logout(a,sa,'999002041',ra) then raise exception 'logout denied';end if;
 begin perform public.v4_offchain_read_intent(a,sa,'999002041',ra,ia);raise exception 'logged out intent allowed';exception when insufficient_privilege then null;end;
 if not public.r5_oauth_logout(c,sc,'999003301',rc) or public.v4_offchain_read_payment_attempt(c,sc,'999003301',rc,pa.intent_id) is not null or public.v4_offchain_list_payment_attempts(c,sc,'999003301',rc,'-100999003301') is not null then raise exception 'logged out attempt leak';end if;
end $read$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f4000000-0000-4000-8000-000000000012';
set local role service_role;
do $expiry$ declare r timestamptz; i uuid;begin
 select revision into strict r from v4_channel_admin_private.r5_session_guard where session_id='f4000000-0000-4000-8000-000000000012';
 select id into strict i from public.v4_offchain_purchase_intents where buyer_actor='10000000-0000-4000-8000-000000000242' and chat_id='-100999002041';
 begin perform public.v4_offchain_read_intent('10000000-0000-4000-8000-000000000242','f4000000-0000-4000-8000-000000000012','999002042',r,i);raise exception 'expired intent allowed';exception when insufficient_privilege then null;end;
end $expiry$;
reset role;
rollback;
select 'PASS three actual business reader RPCs: own intent/attempt/list, foreign object/session, stale revision, logout, expiry, direct identity ACL closed; rollback';
