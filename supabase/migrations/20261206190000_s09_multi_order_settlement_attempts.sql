-- S09: migrate the existing single-order irreversible settlement lock to
-- one immutable attempt per verified Mainnet Marketplace order.
-- This migration does NOT release broadcasts, retry, or clear order 1.
-- The unique order_id key and all existing attempt rows remain in place.
ALTER TABLE public.mainnet_s09_settlement_attempts
  DROP CONSTRAINT IF EXISTS mainnet_s09_settlement_attempts_order_id_check;
ALTER TABLE public.mainnet_s09_settlement_attempts
  ADD CONSTRAINT mainnet_s09_settlement_attempts_order_id_check
  CHECK (
    order_id ~ '^[1-9][0-9]{0,19}$'
    AND length(order_id) <= 20
    AND order_id::numeric <= 18446744073709551615
  );
-- Keep the permanent first-attempt identity immutable even for service_role.
CREATE OR REPLACE FUNCTION public.mainnet_s09_reject_attempt_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Mainnet settlement attempts are immutable';
END;
$$;
DROP TRIGGER IF EXISTS mainnet_s09_settlement_attempt_immutable
  ON public.mainnet_s09_settlement_attempts;
CREATE TRIGGER mainnet_s09_settlement_attempt_immutable
  BEFORE UPDATE OR DELETE ON public.mainnet_s09_settlement_attempts
  FOR EACH ROW EXECUTE FUNCTION public.mainnet_s09_reject_attempt_mutation();
REVOKE ALL ON FUNCTION public.mainnet_s09_reject_attempt_mutation() FROM PUBLIC;
COMMENT ON TABLE public.mainnet_s09_settlement_attempts IS
  'One irreversible attempt lock per Mainnet uint64 order. Order 1 history remains; no automatic retries or public access.';
