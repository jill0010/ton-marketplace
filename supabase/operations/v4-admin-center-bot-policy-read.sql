BEGIN;
-- Read-only policy snapshots follow the existing basic-session allowlist.
-- Root role, live membership, proof, session lifetime and all write gates remain unchanged.
DO $upgrade$
DECLARE sig text; body text; anchor text:='v4_ops_private.member_for_session()';
BEGIN
 FOREACH sig IN ARRAY ARRAY['public.v4_ops_customer_lookup_policy()','public.v4_ops_trade_broadcast_policy()'] LOOP
  body:=pg_get_functiondef(sig::regprocedure);
  IF (length(body)-length(replace(body,anchor,'')))/length(anchor)<>1 OR position('IF NOT m.is_root' IN body)=0 THEN RAISE EXCEPTION 'Unexpected Bot read gate: %',sig;END IF;
  EXECUTE replace(body,anchor,'v4_ops_private.member_for_basic_session()');
 END LOOP;
END $upgrade$;
COMMIT;
