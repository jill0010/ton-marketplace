-- Verify only the minimal *synthetic* legacy prerequisites expected by this
-- isolated fixture. This is NOT certification of the historical base schema.
DO $foundation_base$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('public.products','id','uuid'),('public.products','type','text'),
 ('public.products','price','numeric'),('public.products','currency','text'),
 ('public.products','status','text'),('public.products','created_at','timestamp with time zone'),
 ('public.ton_proof_challenges','payload','text'),
 ('public.ton_proof_challenges','attempt_id','uuid'),
 ('public.ton_proof_challenges','expires_at','bigint')
 ) x(rel,col,typ) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE c.oid=to_regclass(r.rel) AND c.relkind='r' AND c.relrowsecurity
    AND a.attname=r.col AND a.attnum>0 AND NOT a.attisdropped AND format_type(a.atttypid,a.atttypmod)=r.typ)
  THEN RAISE EXCEPTION 'W03_FOUNDATION_BASE_MISSING_OR_DRIFT'; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid
    WHERE k.conrelid='public.products'::regclass AND k.contype='p' AND k.convalidated AND NOT k.condeferrable
    AND a.attname='id' AND k.conkey=ARRAY[a.attnum])
 OR NOT EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid
    WHERE k.conrelid='public.ton_proof_challenges'::regclass AND k.contype='p' AND k.convalidated AND NOT k.condeferrable
    AND a.attname='payload' AND k.conkey=ARRAY[a.attnum])
 THEN RAISE EXCEPTION 'W03_FOUNDATION_BASE_MISSING_OR_DRIFT'; END IF;
END $foundation_base$;
