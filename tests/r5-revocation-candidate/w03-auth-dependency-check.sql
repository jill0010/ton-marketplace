-- No wildcard grants in the production path. Only isolated lab privileges.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA w03_authlab_auth,w03_authlab_public,w03_authlab_private FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION w03_authlab_public.v4_ops_legacy_root_access(boolean), w03_authlab_public.v4_ops_legacy_wallet_admission(boolean),w03_authlab_public.is_premium_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION w03_authlab_public.v4_catalog_item_visible(text) TO anon,authenticated;
CREATE TRIGGER w03_lab_fast BEFORE UPDATE OF status ON w03_authlab_public.premium_orders FOR EACH ROW EXECUTE FUNCTION w03_authlab_public.v4_guard_premium_fast_order();
CREATE TRIGGER w03_lab_ton BEFORE INSERT OR UPDATE OF payment_method ON w03_authlab_public.premium_orders FOR EACH ROW EXECUTE FUNCTION w03_authlab_public.v4_premium_ton_only_order_guard();
-- Valid native AAL2 still works; expired, mismatched, anonymous and unsigned
-- fast root paths fail closed. Claims are set by fixture owner, never via API.
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','aal2') IS NOT NULL;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF NOT w03_authlab_public.is_premium_admin() OR NOT w03_authlab_public.v4_ops_legacy_root_access(false) OR w03_authlab_public.v4_ops_legacy_root_access(NULL) THEN RAISE EXCEPTION 'valid native root or null guard regression'; END IF; END $$;
RESET ROLE;
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','aal2') IS NOT NULL;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF w03_authlab_public.v4_ops_legacy_root_access(false) OR w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'expired native session accepted'; END IF; END $$;
RESET ROLE;
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000003','aal2') IS NOT NULL;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF NOT w03_authlab_public.v4_ops_legacy_root_access(false) OR w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'unsigned fast AAL2 sensitive operation accepted'; END IF; END $$;
RESET ROLE;
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000004','aal1') IS NOT NULL;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF NOT w03_authlab_public.v4_ops_legacy_root_access(false) OR w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'wallet-only read/write gate regression'; END IF; END $$;
RESET ROLE;
INSERT INTO w03_authlab_private.wallet_step_receipts VALUES('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','fixture-root',1,now(),'wallet');
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF NOT w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'signed root blocked'; END IF; END $$;
RESET ROLE;
UPDATE w03_authlab_private.wallet_step_receipts SET verified_at=now()-interval '6 minutes';
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF w03_authlab_public.is_premium_admin() OR NOT w03_authlab_public.v4_ops_legacy_root_access(false) THEN RAISE EXCEPTION 'expired signature accepted'; END IF; END $$;
RESET ROLE;
UPDATE w03_authlab_private.members SET revision=2 WHERE is_root;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF w03_authlab_public.v4_ops_legacy_root_access(false) OR w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'revoked revision accepted'; END IF; END $$;
RESET ROLE;
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000005','aal2') IS NOT NULL;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'employee obtained legacy root'; END IF; END $$;
RESET ROLE;
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000005','aal2') IS NOT NULL;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'account-switched session admitted'; END IF; END $$;
RESET ROLE;
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','aal2',true) IS NOT NULL;
SET LOCAL ROLE authenticated;
DO $$ BEGIN IF w03_authlab_public.is_premium_admin() THEN RAISE EXCEPTION 'anonymous root claim admitted'; END IF; END $$;
RESET ROLE;
DO $$ BEGIN IF has_function_privilege('anon','w03_authlab_public.v4_ops_legacy_root_access(boolean)','EXECUTE') OR has_function_privilege('service_role','w03_authlab_public.v4_ops_legacy_root_access(boolean)','EXECUTE') OR has_schema_privilege('authenticated','w03_authlab_private','USAGE') OR has_table_privilege('authenticated','w03_authlab_private.members','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'lab ACL widened'; END IF; END $$;
-- P3/P4 employee admission boundary. This is a source-derived isolated SQL
-- fixture, not actual employee provisioning, wallet signing or delivery.
-- The prior employee root-denial test had no valid application session.
-- Test the harder case: an active, correctly bound employee with valid step
-- receipt must be admitted as that employee, but never become legacy root.
INSERT INTO w03_authlab_private.sessions
 SELECT id,user_id,'fixture-employee',1,now()+interval '1 hour'
 FROM w03_authlab_auth.sessions WHERE id='20000000-0000-4000-8000-000000000005';
INSERT INTO w03_authlab_private.fast_sessions
 SELECT id,user_id,'fixture-employee',1,now(),now(),now()+interval '1 hour',true
 FROM w03_authlab_auth.sessions WHERE id='20000000-0000-4000-8000-000000000005';
SELECT w03_authlab_public.fixture_claims('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000005','aal1') IS NOT NULL;
DO $w03_staff$
DECLARE
 sid constant uuid := '20000000-0000-4000-8000-000000000005';
 employee constant uuid := '10000000-0000-4000-8000-000000000002';
 root_actor constant uuid := '10000000-0000-4000-8000-000000000001';
 m w03_authlab_private.members;
 scenario text;
 basic_cases constant text[] := ARRAY[
   'disabled_member','expired_member','new_revision','missing_app_session',
   'wrong_wallet_link','expired_native','deleted_native','wrong_native_actor',
   'idle_expired','hard_expired','fast_policy_disabled','wallet_login_disabled',
   'anonymous_claim','switched_account'
 ];
 step_cases constant text[] := ARRAY[
   'missing_receipt','receipt_actor','receipt_wallet','receipt_revision',
   'receipt_mode','receipt_stale','receipt_future'
 ];
BEGIN
 -- Private SECURITY INVOKER functions are called by the lab owner only;
 -- their returned member is a fixture and not a grant to any client role.
 IF w03_authlab_private.auth_session() IS DISTINCT FROM sid THEN
   RAISE EXCEPTION 'W03_STAFF_NATIVE_BINDING_FAILED';
 END IF;
 m:=w03_authlab_private.member_for_basic_session();
 IF m.actor IS DISTINCT FROM employee OR m.wallet IS DISTINCT FROM 'fixture-employee'
 OR m.revision IS DISTINCT FROM 1 OR m.is_root IS DISTINCT FROM false
 OR m.active IS DISTINCT FROM true THEN RAISE EXCEPTION 'W03_STAFF_BASIC_BINDING_FAILED'; END IF;
 BEGIN
   PERFORM w03_authlab_private.member_for_session();
   RAISE EXCEPTION 'W03_STAFF_UNSIGNED_STEP_ADMITTED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO w03_authlab_private.wallet_step_receipts VALUES(sid,employee,'fixture-employee',1,now(),'wallet');
 m:=w03_authlab_private.member_for_session();
 IF m.actor IS DISTINCT FROM employee OR m.wallet IS DISTINCT FROM 'fixture-employee'
 OR m.revision IS DISTINCT FROM 1 OR m.is_root IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'W03_STAFF_STEP_BINDING_FAILED'; END IF;

 -- Each scenario mutation is isolated in a subtransaction, always rolled
 -- back by a private sentinel after the expected 42501 denial. Unexpected
 -- exceptions or an admitted call fail the enclosing fixture transaction.
 FOREACH scenario IN ARRAY basic_cases LOOP
   BEGIN
     CASE scenario
       WHEN 'disabled_member' THEN UPDATE w03_authlab_private.members SET active=false WHERE actor=employee;
       WHEN 'expired_member' THEN UPDATE w03_authlab_private.members SET expires_at=now()-interval '1 minute' WHERE actor=employee;
       WHEN 'new_revision' THEN UPDATE w03_authlab_private.members SET revision=2 WHERE actor=employee;
       WHEN 'missing_app_session' THEN DELETE FROM w03_authlab_private.sessions WHERE session_id=sid;
       WHEN 'wrong_wallet_link' THEN UPDATE w03_authlab_private.sessions SET wallet='fixture-root' WHERE session_id=sid;
       WHEN 'expired_native' THEN UPDATE w03_authlab_auth.sessions SET not_after=now()-interval '1 minute' WHERE id=sid;
       WHEN 'deleted_native' THEN DELETE FROM w03_authlab_auth.sessions WHERE id=sid;
       WHEN 'wrong_native_actor' THEN UPDATE w03_authlab_auth.sessions SET user_id=root_actor WHERE id=sid;
       WHEN 'idle_expired' THEN UPDATE w03_authlab_private.fast_sessions SET last_active_at=now()-interval '31 minutes' WHERE session_id=sid;
       WHEN 'hard_expired' THEN UPDATE w03_authlab_private.fast_sessions SET hard_expires_at=now()-interval '1 minute' WHERE session_id=sid;
       WHEN 'fast_policy_disabled' THEN UPDATE w03_authlab_private.fast_session_policy SET enabled=false WHERE singleton;
       WHEN 'wallet_login_disabled' THEN UPDATE w03_authlab_private.wallet_login_policy SET enabled=false WHERE singleton;
       WHEN 'anonymous_claim' THEN PERFORM w03_authlab_public.fixture_claims(employee,sid,'aal1',true);
       WHEN 'switched_account' THEN PERFORM w03_authlab_public.fixture_claims(root_actor,sid,'aal1');
       ELSE RAISE EXCEPTION 'unknown fixture case';
     END CASE;
     BEGIN
       PERFORM w03_authlab_private.member_for_basic_session();
       RAISE EXCEPTION 'W03_STAFF_INVALID_BASIC_ADMITTED: %',scenario;
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     BEGIN
       PERFORM w03_authlab_private.member_for_session();
       RAISE EXCEPTION 'W03_STAFF_INVALID_STEP_ADMITTED: %',scenario;
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     RAISE SQLSTATE 'W0301' USING MESSAGE='W03_STAFF_FIXTURE_RESET';
   EXCEPTION WHEN SQLSTATE 'W0301' THEN
     IF SQLERRM IS DISTINCT FROM 'W03_STAFF_FIXTURE_RESET' THEN RAISE; END IF;
   END;
 END LOOP;
 FOREACH scenario IN ARRAY step_cases LOOP
   BEGIN
     CASE scenario
       WHEN 'missing_receipt' THEN DELETE FROM w03_authlab_private.wallet_step_receipts WHERE session_id=sid;
       WHEN 'receipt_actor' THEN UPDATE w03_authlab_private.wallet_step_receipts SET actor=root_actor WHERE session_id=sid;
       WHEN 'receipt_wallet' THEN UPDATE w03_authlab_private.wallet_step_receipts SET wallet='fixture-root' WHERE session_id=sid;
       WHEN 'receipt_revision' THEN UPDATE w03_authlab_private.wallet_step_receipts SET revision=2 WHERE session_id=sid;
       WHEN 'receipt_mode' THEN UPDATE w03_authlab_private.wallet_step_receipts SET mode='totp' WHERE session_id=sid;
       WHEN 'receipt_stale' THEN UPDATE w03_authlab_private.wallet_step_receipts SET verified_at=now()-interval '6 minutes' WHERE session_id=sid;
       WHEN 'receipt_future' THEN UPDATE w03_authlab_private.wallet_step_receipts SET verified_at=now()+interval '1 hour' WHERE session_id=sid;
       ELSE RAISE EXCEPTION 'unknown fixture case';
     END CASE;
     m:=w03_authlab_private.member_for_basic_session();
     IF m.actor IS DISTINCT FROM employee OR m.is_root IS DISTINCT FROM false THEN
       RAISE EXCEPTION 'W03_STAFF_BASIC_DENIED_BY_STEP_ONLY_CHANGE';
     END IF;
     BEGIN
       PERFORM w03_authlab_private.member_for_session();
       RAISE EXCEPTION 'W03_STAFF_INVALID_RECEIPT_ADMITTED: %',scenario;
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     RAISE SQLSTATE 'W0301' USING MESSAGE='W03_STAFF_FIXTURE_RESET';
   EXCEPTION WHEN SQLSTATE 'W0301' THEN
     IF SQLERRM IS DISTINCT FROM 'W03_STAFF_FIXTURE_RESET' THEN RAISE; END IF;
   END;
 END LOOP;
 m:=w03_authlab_private.member_for_session();
 IF m.actor IS DISTINCT FROM employee OR m.revision IS DISTINCT FROM 1
 OR m.is_root IS DISTINCT FROM false THEN RAISE EXCEPTION 'W03_STAFF_FIXTURE_NOT_RESTORED'; END IF;
END $w03_staff$;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
 IF w03_authlab_public.v4_ops_legacy_root_access(false) IS DISTINCT FROM false
 OR w03_authlab_public.v4_ops_legacy_root_access(true) IS DISTINCT FROM false
 OR w03_authlab_public.is_premium_admin() IS DISTINCT FROM false THEN RAISE EXCEPTION 'W03_VALID_STAFF_BECAME_ROOT'; END IF;
 BEGIN
   PERFORM w03_authlab_private.member_for_session();
   RAISE EXCEPTION 'W03_STAFF_PRIVATE_STEP_EXPOSED';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ DECLARE role_name text; sig text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   FOREACH sig IN ARRAY ARRAY['auth_session()','member_for_basic_session()','member_for_session()'] LOOP
     IF has_function_privilege(role_name,'w03_authlab_private.'||sig,'EXECUTE')
     OR has_schema_privilege(role_name,'w03_authlab_private','USAGE')
     THEN RAISE EXCEPTION 'W03_STAFF_PRIVATE_AUTHORITY_EXPOSED'; END IF;
   END LOOP;
 END LOOP;
END $$;
SELECT 'W03_P3_STAFF_AUTHORIZATION_MATRIX_PASS';
-- Catalog helper must fail closed without its config record and for bad/paused items.
SET LOCAL ROLE anon;
DO $$ BEGIN IF w03_authlab_public.v4_catalog_item_visible('0:'||repeat('a',64)) THEN RAISE EXCEPTION 'missing catalog control admitted'; END IF; END $$;
RESET ROLE;
INSERT INTO w03_authlab_public.v4_admin_controls VALUES(1,ARRAY['item:0:'||repeat('b',64)]);
SET LOCAL ROLE anon;
DO $$ BEGIN IF NOT w03_authlab_public.v4_catalog_item_visible('0:'||repeat('a',64)) OR w03_authlab_public.v4_catalog_item_visible('0:'||repeat('b',64)) OR w03_authlab_public.v4_catalog_item_visible('bad') THEN RAISE EXCEPTION 'catalog guard regression'; END IF; END $$;
RESET ROLE;
-- Historical paid matching invoices only; new non-TON orders remain blocked.
INSERT INTO w03_authlab_public.v4_premium_stablecoin_invoices VALUES('30000000-0000-4000-8000-000000000001','USDT','ETH','10000000-0000-4000-8000-000000000001','fixture-buyer','quarter','fixture-recipient','fixture-receiver');
INSERT INTO w03_authlab_public.premium_orders VALUES('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','fixture-buyer','quarter','fixture-recipient','fixture-receiver','USDT_ETH','payment_detected',now());
INSERT INTO w03_authlab_public.premium_orders(id,payment_method,status) VALUES('30000000-0000-4000-8000-000000000002','GRAM','pending');
DO $$ BEGIN
 BEGIN INSERT INTO w03_authlab_public.premium_orders(id,payment_method,status) VALUES('30000000-0000-4000-8000-000000000003','USDT_ETH','pending'); RAISE EXCEPTION 'new non-TON order admitted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE w03_authlab_public.premium_orders SET payment_method='USDT_TON' WHERE id='30000000-0000-4000-8000-000000000002'; RAISE EXCEPTION 'payment route mutable'; EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO w03_authlab_public.v4_premium_fast_receipts VALUES('30000000-0000-4000-8000-000000000001','pending',true,now());
DO $$ BEGIN
 BEGIN UPDATE w03_authlab_public.premium_orders SET status='processing' WHERE id='30000000-0000-4000-8000-000000000001'; RAISE EXCEPTION 'unreviewed receipt admitted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'fast receipt awaits reliable finality review' THEN RAISE; END IF; END;
END $$;
UPDATE w03_authlab_public.v4_premium_fast_receipts SET state='finalized',last_error=false;
UPDATE w03_authlab_public.premium_orders SET status='processing' WHERE id='30000000-0000-4000-8000-000000000001';
UPDATE w03_authlab_public.v4_premium_fast_receipts SET state='reorg';
DO $$ BEGIN
 BEGIN UPDATE w03_authlab_public.premium_orders SET status='completed' WHERE id='30000000-0000-4000-8000-000000000001'; RAISE EXCEPTION 'reorg completed'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'reorganized payment quarantined' THEN RAISE; END IF; END;
END $$;
UPDATE w03_authlab_public.premium_orders SET status='exception' WHERE id='30000000-0000-4000-8000-000000000001';
DO $$ BEGIN IF (SELECT count(*) FROM w03_authlab_public.premium_orders)<>2 THEN RAISE EXCEPTION 'fixture history lost'; END IF; END $$;
ROLLBACK;
