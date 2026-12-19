-- REVIEW ONLY, disposable integrated lab. Existing lifecycle owners preserved.
begin;
set local search_path=pg_catalog;
do $guard$ declare f text;h text;begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 for f,h in select * from (values
 ('public.v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text)','266f8c1f2204b2866cda0ce9a47a297f'),
 ('public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)','d5397635f5b0ae8708929df8d6ae8a9f'),
 ('public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','924750b911c1821eeb056ca77254e280'),
 ('public.v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text)','657b09b9896dd1de820b3c1c328c76e1')
 ) v(f,h) loop
  if to_regprocedure(f) is null or md5(pg_get_functiondef(to_regprocedure(f))) is distinct from h then raise exception 'R6 C installed source drift %',f;end if;
 end loop;
end $guard$;
-- Legacy public service-only alias uses the common native guard then the
-- already restricted lifecycle writer. Never restore service table DML.
create or replace function public.v4_offchain_issue_test_wallet_challenge(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
begin
 if p_payload is null or p_payload !~ '^offchain-test-v1:[0-9a-f]{64}$' or not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 return public.r5_issue_test_wallet_attempt(p_actor,p_session,p_id,p_verified_at,p_payload);
end $fn$;

-- Keep the original append-only outcome semantics. Recovery of an existing
-- attempt is actor/Telegram scoped, not a new payment or retry authorization.
create or replace function public.v4_offchain_record_payment_attempt(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_attempt uuid,p_outcome text,p_boc text)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 if p_outcome is null or p_outcome not in ('wallet_response','wallet_rejected','outcome_unknown') then return false;end if;
 if p_outcome='wallet_response' then
  if p_boc is null or length(p_boc) not between 1 and 16384 or p_boc !~ '^[A-Za-z0-9+/]+={0,2}$' then return false;end if;
 elsif p_boc is not null then return false;end if;
 -- The attempt table is append-only for service_role. Do not add UPDATE
 -- grants merely to row-lock it. Serialize exact result calls by attempt.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_attempt::text,41969));
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 insert into public.v4_offchain_payment_attempt_results(attempt_id,outcome,wallet_boc)
 select attempt_id,p_outcome,p_boc from public.v4_offchain_payment_attempts where attempt_id=p_attempt and buyer_actor=p_actor and buyer_id=p_id
 on conflict do nothing;
 if found then return true;end if;
 return exists(select 1 from public.v4_offchain_payment_attempt_results e join public.v4_offchain_payment_attempts a using(attempt_id)
 where a.attempt_id=p_attempt and a.buyer_actor=p_actor and a.buyer_id=p_id and e.outcome=p_outcome and e.wallet_boc is not distinct from p_boc);
end $fn$;
do $acl$ declare f text;r text;t text;begin
 foreach f in array array['public.v4_offchain_issue_test_wallet_challenge(uuid,uuid,text,timestamptz,text)','public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)','public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','public.v4_offchain_record_payment_attempt(uuid,uuid,text,timestamptz,uuid,text,text)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'R6 C RPC ACL mismatch % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure(f) and p.proconfig @> array['search_path=""'] and ((p.proname in ('v4_offchain_consume_test_wallet_challenge','r5_issue_test_wallet_attempt') and p.prosecdef and o.rolname='r5_wallet_lifecycle_owner' and not(o.rolcanlogin or o.rolsuper or o.rolbypassrls)) or (p.proname in ('v4_offchain_issue_test_wallet_challenge','v4_offchain_record_payment_attempt') and not p.prosecdef and o.rolname='r5_lab'))) then raise exception 'R6 C owner/mode drift %',f;end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or x.is_grantable)) then raise exception 'R6 C unsafe grant %',f;end if;
 end loop;
 foreach t in array array['public.v4_offchain_test_wallet_challenges','public.v4_offchain_test_wallet_proofs'] loop
  if has_table_privilege('service_role',t,'INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('service_role',t,'INSERT,UPDATE') then raise exception 'R6 C proof direct mutation reopened';end if;
 end loop;
 foreach t in array array['public.v4_offchain_payment_attempts','public.v4_offchain_payment_attempt_results'] loop
  if has_table_privilege('service_role',t,'UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('service_role',t,'UPDATE') then raise exception 'R6 C append-only permission drift';end if;
 end loop;
end $acl$;
commit;
