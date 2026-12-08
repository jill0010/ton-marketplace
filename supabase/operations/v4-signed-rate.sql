BEGIN;
CREATE TABLE IF NOT EXISTS public.v4_spot_rate_cache (
 id integer PRIMARY KEY CHECK(id=1),
 rate_micros bigint NOT NULL CHECK(rate_micros BETWEEN 1 AND 1000000000),
 observed_at_epoch bigint NOT NULL CHECK(observed_at_epoch BETWEEN 1 AND 4294967205)
);
ALTER TABLE public.v4_spot_rate_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_spot_rate_cache FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON public.v4_spot_rate_cache TO service_role;
CREATE OR REPLACE FUNCTION public.v4_store_spot_rate(p_rate bigint,p_observed bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE prior public.v4_spot_rate_cache%ROWTYPE; scopes text[];
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(71200213);
 SELECT paused INTO scopes FROM public.v4_admin_controls WHERE id=1 FOR SHARE;
 IF NOT FOUND OR scopes && ARRAY['all','rate'] THEN RETURN false; END IF;
 IF p_rate IS NULL OR p_rate NOT BETWEEN 1 AND 1000000000 OR p_observed IS NULL OR p_observed<extract(epoch FROM now())-35 OR p_observed>extract(epoch FROM now()) THEN RETURN false; END IF;
 SELECT * INTO prior FROM public.v4_spot_rate_cache WHERE id=1 FOR UPDATE;
 IF FOUND AND (p_observed<=prior.observed_at_epoch OR abs(p_rate-prior.rate_micros)*100>prior.rate_micros*5) THEN RETURN false; END IF;
 INSERT INTO public.v4_spot_rate_cache(id,rate_micros,observed_at_epoch) VALUES(1,p_rate,p_observed)
 ON CONFLICT(id) DO UPDATE SET rate_micros=excluded.rate_micros,observed_at_epoch=excluded.observed_at_epoch;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.v4_store_spot_rate(bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_store_spot_rate(bigint,bigint) TO service_role;
-- Existing purchase intent RLS and grants remain unchanged; only a public
-- signed authorization, never a secret signing key, is stored.
ALTER TABLE public.marketplace_v3_mainnet_purchase_intents ADD COLUMN IF NOT EXISTS v4_signed_payload text CHECK(v4_signed_payload IS NULL OR length(v4_signed_payload) BETWEEN 1 AND 2048);
COMMIT;
