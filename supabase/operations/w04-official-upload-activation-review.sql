-- REVIEW ONLY: disposable PostgreSQL 17 fixture; never use this file on Staging.
-- Trusted future owner-local executor must verify signed one-attempt target intent,
-- exact prior target catalog/binding, native Auth and TON proof using the private
-- candidate adapter; bind verified claims/evidence as parameters inside the txn.
-- No public RPC, client write grant, real login, credential or COMMIT.
BEGIN;
SET LOCAL search_path='pg_catalog';
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
DO $review$
BEGIN
 IF current_database()<>'w04_draft_test' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
 OR current_setting('server_version_num')::int/10000<>17
 THEN RAISE EXCEPTION 'W04_ACTIVATION_REVIEW_ONLY'; END IF;
END $review$;

-- The actual signed wrapper must replace only the review envelope with exact
-- target/permit and metadata-delta checks, never simply change ROLLBACK to COMMIT.
DO $activate$
DECLARE
 e jsonb:=current_setting('w04.activation_verified_evidence',true)::jsonb;
 c jsonb:=auth.jwt(); a uuid; sid uuid; w text; version text; n integer; bound_actor text;
 own oid; ns oid; role_pair record; caller_ids oid[]; backend_ids oid[];
 audit_seq regclass; audit_last bigint; audit_called boolean; audit_id bigint;
BEGIN
 -- Same lock as the existing P3 root invite/redeem and sensitive authorization.
 PERFORM pg_advisory_xact_lock(481027);
 IF session_user<>current_user OR current_setting('createrole_self_grant')<>''
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
 THEN RAISE EXCEPTION 'W04_ACTIVATION_INSTALLER'; END IF;
 SELECT oid,nspowner INTO STRICT ns,own FROM pg_namespace WHERE nspname='w04_official_private';
 IF own<>current_user::regrole THEN RAISE EXCEPTION 'W04_ACTIVATION_OWNER'; END IF;
 SELECT count(DISTINCT lower(x.m[1])),min(lower(x.m[1])) INTO n,bound_actor
 FROM pg_proc p CROSS JOIN LATERAL regexp_matches(p.prosrc,'([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})','gi') x(m)
 WHERE p.oid=to_regprocedure('public.v4_ops_legacy_root_access(boolean)') AND p.proowner=own
 AND p.prosecdef AND cardinality(p.proconfig)=1 AND p.proconfig[1] IN ('search_path=""','search_path=');
 IF n<>1 OR e IS NULL OR jsonb_typeof(e) IS DISTINCT FROM 'object'
 OR NOT e ?& ARRAY['actor','session_id','wallet','wallet_version','permit_id','proof_at','issued_at','expires_at']
 OR (SELECT count(*) FROM jsonb_object_keys(e))<>8
 OR e->>'actor' IS DISTINCT FROM bound_actor OR auth.uid()::text IS DISTINCT FROM bound_actor
 OR c->>'sub' IS DISTINCT FROM bound_actor OR c->>'session_id' IS DISTINCT FROM e->>'session_id'
 OR c->>'role' IS DISTINCT FROM 'authenticated' OR c->>'is_anonymous' IS DISTINCT FROM 'false'
 OR c->>'aal' IS DISTINCT FROM 'aal2' OR NOT v4_ops_private.recent_native_totp()
 OR coalesce(c->>'exp','') !~ '^[0-9]{1,12}$'
 OR (c->>'exp')::numeric<=extract(epoch FROM clock_timestamp())
 THEN RAISE EXCEPTION 'W04_ACTIVATION_NATIVE'; END IF;
 a:=auth.uid();sid:=v4_ops_private.formal_session();w:=e->>'wallet';version:=e->>'wallet_version';
 IF sid::text IS DISTINCT FROM e->>'session_id' OR w IS NULL OR w !~ '^0:[0-9a-f]{64}$'
 OR version IS NULL OR length(version) NOT BETWEEN 1 AND 16 OR coalesce(e->>'permit_id','') !~ '^[0-9a-f]{64}$'
 OR coalesce(e->>'proof_at','') !~ '^[0-9]{1,12}$' OR coalesce(e->>'issued_at','') !~ '^[0-9]{1,12}$' OR coalesce(e->>'expires_at','') !~ '^[0-9]{1,12}$'
 THEN RAISE EXCEPTION 'W04_ACTIVATION_PROOF'; END IF;
 IF (e->>'issued_at')::numeric>(e->>'proof_at')::numeric
 OR (e->>'proof_at')::numeric>extract(epoch FROM clock_timestamp())+5
 OR (e->>'expires_at')::numeric<=extract(epoch FROM clock_timestamp())
 OR (e->>'expires_at')::numeric-(e->>'issued_at')::numeric NOT BETWEEN 1 AND 300
 THEN RAISE EXCEPTION 'W04_ACTIVATION_PROOF'; END IF;
 PERFORM 1 FROM auth.sessions WHERE id=sid AND user_id=a AND (not_after IS NULL OR not_after>clock_timestamp()) FOR SHARE;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions WHERE session_id=sid)
 OR EXISTS(SELECT 1 FROM v4_ops_private.sessions WHERE session_id=sid)
 OR EXISTS(SELECT 1 FROM v4_ops_private.wallet_proofs WHERE session_id=sid)
 THEN RAISE EXCEPTION 'W04_ACTIVATION_SESSION'; END IF;
 -- No preexisting root/config/member changes; all three roles must be fresh.
 LOCK TABLE v4_ops_private.root_config,v4_ops_private.members IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 IF EXISTS(SELECT 1 FROM v4_ops_private.root_config) OR EXISTS(SELECT 1 FROM v4_ops_private.members)
 OR EXISTS(SELECT 1 FROM v4_ops_private.audit WHERE action='w04_root_activated')
 THEN RAISE EXCEPTION 'W04_ACTIVATION_ALREADY_INITIALIZED'; END IF;
 SELECT array_agg(oid ORDER BY rolname) INTO caller_ids FROM pg_roles WHERE rolname IN
  ('w04_official_draft_caller','w04_official_proof_caller','w04_official_review_caller');
 IF cardinality(caller_ids) IS DISTINCT FROM 3 OR EXISTS(SELECT 1 FROM pg_roles WHERE oid=ANY(caller_ids)
  AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE left(rolname,13)='w04_official_' AND NOT oid=ANY(caller_ids))
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member=ANY(caller_ids) OR
  (roleid=ANY(caller_ids) AND NOT(member=own AND admin_option AND NOT inherit_option AND NOT set_option)))
 THEN RAISE EXCEPTION 'W04_ACTIVATION_CALLERS'; END IF;
 -- Reuse the real closed function ACL whitelist; no other functions or schema
 -- grants are created/changed by activation.
 IF EXISTS(WITH expected(role_name,fn) AS (VALUES
  ('w04_official_draft_caller','authorize()'),('w04_official_draft_caller','read_publication_batch(text[])'),
  ('w04_official_draft_caller','upload_and_publish_batch(jsonb)'),('w04_official_draft_caller','resolve_upload_identifiers(jsonb)'),
  ('w04_official_proof_caller','proof_scope(text)'),('w04_official_proof_caller','record_ownership(jsonb)'),('w04_official_proof_caller','proof_scope_for_upload(text)'),
  ('w04_official_review_caller','approve_admission(jsonb)'),('w04_official_review_caller','read_review_status(text)'),('w04_official_review_caller','revoke_admission(text,uuid,text)')),
  want AS (SELECT r.oid grantee,to_regprocedure('w04_official_private.'||x.fn)::oid f FROM expected x JOIN pg_roles r ON r.rolname=x.role_name),
  got AS (SELECT a.grantee,p.oid f FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   WHERE p.pronamespace=ns AND a.grantee<>own AND a.privilege_type='EXECUTE' AND NOT a.is_grantable AND a.grantor=own)
  SELECT 1 FROM ((SELECT * FROM want EXCEPT SELECT * FROM got) UNION ALL (SELECT * FROM got EXCEPT SELECT * FROM want)) d)
 OR EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_proc p WHERE r.oid=ANY(caller_ids) AND p.pronamespace=ns
   AND has_function_privilege(r.oid,p.oid,'EXECUTE') IS DISTINCT FROM EXISTS(
   SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=r.oid AND a.privilege_type='EXECUTE' AND NOT a.is_grantable AND a.grantor=own))
 OR EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_class t WHERE r.oid=ANY(caller_ids) AND t.relnamespace=ns AND t.relkind IN ('r','p','v','m','f')
  AND (has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 OR EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_class t JOIN pg_namespace s ON s.oid=t.relnamespace
  WHERE r.oid=ANY(caller_ids) AND s.nspname IN ('private','v4_ops_private','auth','v4_channel_admin_private')
  AND t.relkind IN ('r','p','v','m','f') AND has_schema_privilege(r.oid,s.oid,'USAGE')
  AND (has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 OR EXISTS(SELECT 1 FROM pg_roles r CROSS JOIN pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE r.oid=ANY(caller_ids) AND p.prosecdef
  AND s.nspname IN ('public','private','v4_ops_private','auth','v4_channel_admin_private')
  AND has_schema_privilege(r.oid,s.oid,'USAGE') AND has_function_privilege(r.oid,p.oid,'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  WHERE p.pronamespace=ns AND a.grantee<>own AND (a.is_grantable OR a.grantor<>own OR a.privilege_type<>'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_namespace s CROSS JOIN LATERAL aclexplode(coalesce(s.nspacl,acldefault('n',s.nspowner))) a
  WHERE s.oid=ns AND a.grantee<>own AND NOT(a.grantee=ANY(caller_ids) AND a.privilege_type='USAGE' AND NOT a.is_grantable AND a.grantor=own))
 OR (SELECT count(*) FROM pg_roles r WHERE r.oid=ANY(caller_ids) AND has_schema_privilege(r.oid,ns,'USAGE') AND NOT has_schema_privilege(r.oid,ns,'CREATE'))<>3
 THEN RAISE EXCEPTION 'W04_ACTIVATION_ACL'; END IF;
 -- A VERIFIED proof only; the private adapter has actually checked the signed
 -- fresh nonce/domain/StateInit/key/network and native Auth. No manual proof,
 -- session/token creation or owner UID/wallet literal. The proof row exists
 -- only inside this transaction and is consumed using the existing helper.
 INSERT INTO v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version)
 VALUES(sid,a,w,version);
 IF v4_ops_private.proved_wallet() IS DISTINCT FROM w THEN RAISE EXCEPTION 'W04_ACTIVATION_PROOF'; END IF;
 INSERT INTO v4_ops_private.root_config(singleton,wallet,activated) VALUES(true,w,true);
 INSERT INTO v4_ops_private.members(wallet,actor,is_root,display_name,scopes,active,expires_at,revision)
 VALUES(w,a,true,'Super Admin','{}',true,NULL,1);
 DELETE FROM v4_ops_private.wallet_proofs WHERE session_id=sid AND actor=a AND wallet=w;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_ACTIVATION_PROOF_CONSUME'; END IF;
 -- Native AAL2 root path requires no private fast/session ticket or other
 -- permission. Verify the already-installed W04 authority before role DDL.
 IF w04_official_private.authorize() IS DISTINCT FROM true THEN RAISE EXCEPTION 'W04_ACTIVATION_ROOT_CHECK'; END IF;
 -- No LOGIN/password yet; actual permission/licensed LOGIN handshake is
 -- separately approved, credentials never appear in the review or GitHub.
 FOR role_pair IN SELECT * FROM (VALUES
  ('w04_official_draft_backend','w04_official_draft_caller'),
  ('w04_official_proof_backend','w04_official_proof_caller'),
  ('w04_official_review_backend','w04_official_review_caller')) v(backend,caller)
 LOOP
  EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS NOREPLICATION',role_pair.backend);
  EXECUTE format('GRANT %I TO %I WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY %I',role_pair.caller,role_pair.backend,current_user);
 END LOOP;
 SELECT array_agg(oid ORDER BY rolname) INTO backend_ids FROM pg_roles WHERE rolname IN
  ('w04_official_draft_backend','w04_official_proof_backend','w04_official_review_backend');
 IF cardinality(backend_ids) IS DISTINCT FROM 3 OR EXISTS(SELECT 1 FROM pg_roles WHERE oid=ANY(backend_ids)
  AND (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR (SELECT count(*) FROM pg_auth_members m WHERE m.roleid=ANY(backend_ids) AND m.member=own AND m.admin_option AND NOT m.set_option AND NOT m.inherit_option)<>3
 OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=ANY(backend_ids) AND NOT(m.member=own AND m.admin_option AND NOT m.set_option AND NOT m.inherit_option))
 OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=ANY(backend_ids) AND NOT(m.roleid=ANY(caller_ids) AND m.grantor=own AND NOT m.admin_option AND NOT m.inherit_option AND m.set_option))
 OR (SELECT count(*) FROM pg_auth_members m WHERE m.member=ANY(backend_ids))<>3
 OR EXISTS(SELECT 1 FROM pg_roles b CROSS JOIN pg_roles c WHERE b.oid=ANY(backend_ids) AND c.oid=ANY(caller_ids)
  AND pg_has_role(b.oid,c.oid,'SET') IS DISTINCT FROM (replace(b.rolname,'_backend','_caller')=c.rolname))
 OR EXISTS(SELECT 1 FROM pg_roles b WHERE b.oid=ANY(backend_ids) AND has_schema_privilege(b.oid,ns,'USAGE,CREATE'))
 OR EXISTS(SELECT 1 FROM pg_roles b CROSS JOIN pg_roles c WHERE b.oid=ANY(backend_ids) AND c.oid=ANY(caller_ids) AND pg_has_role(b.oid,c.oid,'USAGE'))
 OR EXISTS(SELECT 1 FROM pg_roles b CROSS JOIN pg_proc p WHERE b.oid=ANY(backend_ids) AND p.pronamespace=ns AND has_function_privilege(b.oid,p.oid,'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_roles b CROSS JOIN pg_class t JOIN pg_namespace s ON s.oid=t.relnamespace
  WHERE b.oid=ANY(backend_ids) AND s.nspname IN ('private','v4_ops_private','auth','v4_channel_admin_private','w04_official_private')
  AND t.relkind IN ('r','p','v','m','f') AND has_schema_privilege(b.oid,s.oid,'USAGE')
  AND (has_table_privilege(b.oid,t.oid,'SELECT') OR has_any_column_privilege(b.oid,t.oid,'SELECT')))
 OR EXISTS(SELECT 1 FROM pg_roles b CROSS JOIN pg_class t JOIN pg_namespace s ON s.oid=t.relnamespace
  WHERE b.oid=ANY(backend_ids) AND s.nspname IN ('public','private','v4_ops_private','auth','v4_channel_admin_private','w04_official_private')
  AND t.relkind IN ('r','p','v','m','f') AND has_schema_privilege(b.oid,s.oid,'USAGE')
  AND (has_table_privilege(b.oid,t.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(b.oid,t.oid,'INSERT,UPDATE,REFERENCES')))
 OR EXISTS(SELECT 1 FROM pg_roles b CROSS JOIN pg_proc p JOIN pg_namespace s ON s.oid=p.pronamespace WHERE b.oid=ANY(backend_ids) AND p.prosecdef
  AND s.nspname IN ('public','private','v4_ops_private','auth','v4_channel_admin_private','w04_official_private')
  AND has_schema_privilege(b.oid,s.oid,'USAGE') AND has_function_privilege(b.oid,p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'W04_ACTIVATION_ROLE_POST'; END IF;
 -- Original append-only audit semantics; the identity sequence normally
 -- advances even on ROLLBACK. For exact rollback, lock the audit table and
 -- transactionally restart its existing owner-only, increment-one/cache-one
 -- identity sequence, then insert that one id explicitly. Refuse drift;
 -- no historical audit row is updated/deleted, no new sequence is created.
 LOCK TABLE v4_ops_private.audit IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 audit_seq:=pg_get_serial_sequence('v4_ops_private.audit','id')::regclass;
 IF audit_seq IS NULL OR NOT EXISTS(SELECT 1 FROM pg_sequence q JOIN pg_class r ON r.oid=q.seqrelid
  WHERE q.seqrelid=audit_seq AND r.relowner=own AND q.seqincrement=1 AND q.seqcache=1 AND NOT q.seqcycle)
 THEN RAISE EXCEPTION 'W04_ACTIVATION_AUDIT_SEQUENCE'; END IF;
 EXECUTE format('SELECT last_value,is_called FROM %s',audit_seq) INTO audit_last,audit_called;
 audit_id:=audit_last+CASE WHEN audit_called THEN 1 ELSE 0 END;
 IF audit_id<1 OR audit_id>=9223372036854775807 OR EXISTS(SELECT 1 FROM v4_ops_private.audit WHERE id>=audit_id)
 THEN RAISE EXCEPTION 'W04_ACTIVATION_AUDIT_SEQUENCE'; END IF;
 EXECUTE format('ALTER SEQUENCE %s RESTART WITH %s',audit_seq,audit_id+1);
 INSERT INTO v4_ops_private.audit(id,actor,wallet,action,target,detail) OVERRIDING SYSTEM VALUE
 VALUES(audit_id,a,w,'w04_root_activated','w04-official-upload',jsonb_build_object('permit_id',e->>'permit_id','native_aal2',true,'wallet_proof',true,'backend_login',false));
END $activate$;
ROLLBACK;
