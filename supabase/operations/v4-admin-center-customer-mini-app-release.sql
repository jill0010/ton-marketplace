BEGIN;
-- Non-sensitive release policy is independent of the project's bounded Edge Secrets.
-- Only a database operator can alter the singleton; no public or service-role table writes.
CREATE TABLE v4_ops_private.customer_mini_app_release(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 mode text NOT NULL DEFAULT 'disabled' CHECK(mode IN ('disabled','root','verified','public')),
 pages text[] NOT NULL DEFAULT ARRAY['marketplace','assets','orders','auctions','store']::text[],
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 reason text NOT NULL DEFAULT 'Initial disabled deployment' CHECK(length(reason) BETWEEN 5 AND 300),
 CHECK(cardinality(pages) BETWEEN 1 AND 5 AND array_position(pages,NULL) IS NULL
   AND pages <@ ARRAY['marketplace','assets','orders','auctions','store']::text[])
);
ALTER TABLE v4_ops_private.customer_mini_app_release ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_mini_app_release FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO v4_ops_private.customer_mini_app_release(singleton) VALUES(true);

-- Called only by the signature-verifying Edge function. Neither the browser nor
-- the Edge request can supply public/lookup authorization flags. Root mode uses
-- the existing current root's stable Telegram-ID authorization in the projection.
CREATE FUNCTION public.v4_ops_customer_mini_app_release(p_id text,p_page text,p_offset integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; allowed text[]; result jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL
 OR p_page NOT IN ('marketplace','assets','orders','auctions','store')
 OR p_offset IS NULL OR p_offset<0 OR p_offset>180 OR p_offset%20<>0 THEN RAISE EXCEPTION 'INVALID_MINI_APP_REQUEST';END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton;
 IF NOT FOUND OR policy.mode='disabled' THEN RETURN '{"disabled":true}'::jsonb;END IF;
 SELECT ARRAY(SELECT p FROM unnest(ARRAY['marketplace','assets','orders','auctions','store']::text[]) WITH ORDINALITY AS a(p,ord) WHERE p=ANY(policy.pages) ORDER BY ord) INTO allowed;
 IF NOT p_page=ANY(allowed) THEN RETURN '{"denied":true}'::jsonb;END IF;
 result:=public.v4_ops_customer_mini_app(p_id,p_page,p_offset,policy.mode='public',policy.mode='verified');
 IF result->>'ready'='true' THEN RETURN result||jsonb_build_object('pages',allowed);END IF;
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_release(text,text,integer) TO service_role;
COMMIT;
