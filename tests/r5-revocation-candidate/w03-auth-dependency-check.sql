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
