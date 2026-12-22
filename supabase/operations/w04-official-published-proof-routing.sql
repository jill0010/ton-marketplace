-- Forward-only companion to published-lifecycle. One private proof-role
-- dispatcher; no new role, LOGIN, public RPC, table access or permission activation.
BEGIN;
CREATE FUNCTION w04_official_private.published_operation_proof_scope(k text,v bigint,op text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cur record;p w04_official_private.official_catalog;s jsonb;
BEGIN
 IF k IS NULL OR v IS NULL OR v<1 OR v>=9007199254740991 OR op IS NULL OR op NOT IN ('reprice','renew','relist')
 THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 SELECT * INTO STRICT p FROM w04_official_private.official_catalog WHERE asset_key=k FOR UPDATE;
 SELECT * INTO STRICT cur FROM w04_official_private.current_listing_revision(k);
 IF p.kind='bot' OR cur.version<>v OR (op='reprice' AND cur.sale_state<>'listed')
 OR (op='relist' AND cur.sale_state<>'delisted')
 THEN RAISE EXCEPTION 'W04_LISTING_CAS_CONFLICT'; END IF;
 -- Require the retained inventory for either proof path. The original
 -- evidence is still the hard asset-revocation/stock anchor.
 PERFORM 1 FROM w04_official_private.approved_sale_right WHERE asset_key=k FOR SHARE;
 PERFORM 1 FROM w04_official_private.evidence
 WHERE asset_key=k AND revoked_at IS NULL AND inventory_state='reserved' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'W04_PROOF_SCOPE_HOLD'; END IF;
 IF op IN ('renew','relist') THEN
  s:=w04_official_private.published_proof_scope(k,v,true);
  RETURN jsonb_build_object('route','published','scope',s);
 END IF;
 -- Reprice may refresh an original grant ONLY if no new grant has ever
 -- been applied. Never fall back to original after active grant expiry/revocation.
 IF w04_official_private.active_published_grant(k) IS NULL THEN
  s:=w04_official_private.proof_scope(k);
  RETURN jsonb_build_object('route','initial','scope',s);
 END IF;
 s:=w04_official_private.published_proof_scope(k,v,false);
 RETURN jsonb_build_object('route','published','scope',s);
END $$;
REVOKE ALL ON FUNCTION w04_official_private.published_operation_proof_scope(text,bigint,text)
 FROM PUBLIC,anon,authenticated,service_role,w04_official_draft_caller,w04_official_review_caller,w04_official_proof_caller;
GRANT EXECUTE ON FUNCTION w04_official_private.published_operation_proof_scope(text,bigint,text)
 TO w04_official_proof_caller;
COMMIT;
