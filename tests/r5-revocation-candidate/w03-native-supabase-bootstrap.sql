-- A minimal base fixture only; the repository lacks the initial application schema.
-- No auth tables, native auth roles, native auth helpers, or candidate RPCs are mocked.
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_user<>'postgres'
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='auth.users'::regclass AND relrowsecurity)
 OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='auth.sessions'::regclass AND relrowsecurity)
 OR EXISTS(SELECT 1 FROM auth.users)
 OR EXISTS(SELECT 1 FROM auth.sessions)
 OR to_regclass('public.products') IS NOT NULL
 OR to_regclass('private.wallet_identities') IS NOT NULL
 THEN RAISE EXCEPTION 'W03 native fixture: fresh Auth and application database required'; END IF;
END $guard$;
CREATE TABLE public.products(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 type text, price numeric, currency text, status text,
 updated_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.ton_proof_challenges(
 payload text PRIMARY KEY, expires_at bigint NOT NULL, attempt_id uuid NOT NULL
);
ALTER TABLE public.ton_proof_challenges ENABLE ROW LEVEL SECURITY;
COMMIT;
