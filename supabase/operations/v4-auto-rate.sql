BEGIN;
-- Durable one-attempt wallet lane. Never retry an ambiguous wallet submission.
CREATE TABLE IF NOT EXISTS public.v4_auto_rate_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 marketplace_raw text NOT NULL CHECK(marketplace_raw ~ '^0:[0-9a-f]{64}$'),
 oracle_raw text NOT NULL CHECK(oracle_raw ~ '^0:[0-9a-f]{64}$'),
 wallet_seqno bigint NOT NULL CHECK(wallet_seqno BETWEEN 0 AND 4294967295),
 rate_micros bigint NOT NULL CHECK(rate_micros BETWEEN 1 AND 1000000000),
 observed_at_epoch bigint NOT NULL CHECK(observed_at_epoch BETWEEN 1 AND 4294966995),
 expires_at_epoch bigint NOT NULL CHECK(expires_at_epoch=observed_at_epoch+300),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(oracle_raw,wallet_seqno),UNIQUE(marketplace_raw,observed_at_epoch)
);
ALTER TABLE public.v4_auto_rate_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.v4_auto_rate_attempts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT ON public.v4_auto_rate_attempts TO service_role;
CREATE OR REPLACE FUNCTION public.v4_claim_auto_rate(p_marketplace text,p_oracle text,p_seqno bigint,p_rate bigint,p_observed bigint,p_previous uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE prior public.v4_auto_rate_attempts%ROWTYPE; paused_scopes text[];
BEGIN
 PERFORM pg_catalog.pg_advisory_xact_lock(71200209);
 SELECT paused INTO paused_scopes FROM public.v4_admin_controls WHERE id=1 FOR SHARE;
 IF NOT FOUND OR paused_scopes && ARRAY['all','rate'] THEN RETURN false; END IF;
 IF p_observed<extract(epoch FROM now())-60 OR p_observed>extract(epoch FROM now()) THEN RETURN false; END IF;
 SELECT * INTO prior FROM public.v4_auto_rate_attempts WHERE marketplace_raw=p_marketplace ORDER BY created_at DESC,id DESC LIMIT 1;
 IF prior.id IS DISTINCT FROM p_previous THEN RETURN false; END IF;
 IF prior.id IS NOT NULL AND (prior.oracle_raw<>p_oracle OR p_seqno<>prior.wallet_seqno+1 OR p_observed<prior.observed_at_epoch+180) THEN RETURN false; END IF;
 INSERT INTO public.v4_auto_rate_attempts(marketplace_raw,oracle_raw,wallet_seqno,rate_micros,observed_at_epoch,expires_at_epoch)
 VALUES(p_marketplace,p_oracle,p_seqno,p_rate,p_observed,p_observed+300);
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.v4_claim_auto_rate(text,text,bigint,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_claim_auto_rate(text,text,bigint,bigint,bigint,uuid) TO service_role;
COMMIT;
