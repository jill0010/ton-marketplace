-- Entirely synthetic, no actual Auth data, settings, wallets or production identifiers.
BEGIN;
SET LOCAL search_path=pg_catalog;
DO $$ BEGIN
 IF current_database()<>'postgres' OR current_setting('w03.auth_dependency_lab',true) IS DISTINCT FROM 'isolated-source-only-proof'
 OR EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('w03_authlab_public','w03_authlab_auth','w03_authlab_private'))
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper)
 THEN RAISE EXCEPTION 'W03_AUTHLAB_ISOLATION_REQUIRED'; END IF;
END $$;
CREATE SCHEMA w03_authlab_public;
CREATE SCHEMA w03_authlab_auth;
CREATE SCHEMA w03_authlab_private;
REVOKE ALL ON SCHEMA w03_authlab_public,w03_authlab_auth,w03_authlab_private FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA w03_authlab_public TO anon,authenticated,service_role;
CREATE TABLE w03_authlab_auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
CREATE FUNCTION w03_authlab_auth.jwt() RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$SELECT COALESCE(NULLIF(current_setting('w03.synthetic_jwt',true),''),'{}')::jsonb$$;
CREATE FUNCTION w03_authlab_auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$SELECT (w03_authlab_auth.jwt()->>'sub')::uuid$$;
CREATE TABLE w03_authlab_private.members(wallet text PRIMARY KEY,actor uuid UNIQUE NOT NULL,is_root boolean NOT NULL,active boolean NOT NULL,revision bigint NOT NULL,expires_at timestamptz);
CREATE TABLE w03_authlab_private.sessions(session_id uuid PRIMARY KEY,actor uuid,wallet text,revision bigint,expires_at timestamptz);
CREATE TABLE w03_authlab_private.fast_sessions(session_id uuid PRIMARY KEY,actor uuid,wallet text,revision bigint,proof_at timestamptz,last_active_at timestamptz,hard_expires_at timestamptz,wallet_only boolean);
CREATE TABLE w03_authlab_private.wallet_proofs(session_id uuid PRIMARY KEY,actor uuid,wallet text,verified_at timestamptz);
CREATE TABLE w03_authlab_private.fast_session_policy(singleton boolean PRIMARY KEY,enabled boolean);
CREATE TABLE w03_authlab_private.wallet_login_policy(singleton boolean PRIMARY KEY,enabled boolean,wallet_only boolean);
CREATE TABLE w03_authlab_private.wallet_step_policy(singleton boolean PRIMARY KEY,mode text);
CREATE TABLE w03_authlab_private.wallet_step_receipts(session_id uuid PRIMARY KEY,actor uuid,wallet text,revision bigint,verified_at timestamptz,mode text);
CREATE TABLE w03_authlab_public.v4_admin_controls(id int PRIMARY KEY,paused text[]);
CREATE TABLE w03_authlab_public.v4_premium_fast_receipts(invoice_id uuid PRIMARY KEY,state text,last_error boolean,last_checked_at timestamptz);
CREATE TABLE w03_authlab_public.v4_premium_stablecoin_invoices(id uuid PRIMARY KEY,currency text,network text,user_id uuid,buyer_wallet text,plan_id text,recipient_username text,receiver text);
CREATE TABLE w03_authlab_public.premium_orders(id uuid PRIMARY KEY,user_id uuid,buyer_wallet text,plan_id text,recipient_username text,payment_address text,payment_method text,status text,paid_at timestamptz);
REVOKE ALL ON ALL TABLES IN SCHEMA w03_authlab_public,w03_authlab_auth,w03_authlab_private FROM PUBLIC,anon,authenticated,service_role;
-- Fixtures use fabricated subjects and fake address strings; no network interactions.
INSERT INTO w03_authlab_private.members VALUES
 ('fixture-root','10000000-0000-4000-8000-000000000001',true,true,1,NULL),
 ('fixture-employee','10000000-0000-4000-8000-000000000002',false,true,1,NULL);
INSERT INTO w03_authlab_auth.sessions VALUES
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now()+interval '1 hour'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',now()-interval '1 minute'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001',now()+interval '1 hour'),
 ('20000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001',now()+interval '1 hour'),
 ('20000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000002',now()+interval '1 hour');
INSERT INTO w03_authlab_private.fast_session_policy VALUES(true,true);
INSERT INTO w03_authlab_private.wallet_login_policy VALUES(true,true,true);
INSERT INTO w03_authlab_private.wallet_step_policy VALUES(true,'wallet');
INSERT INTO w03_authlab_private.sessions SELECT id,user_id,'fixture-root',1,now()+interval '1 hour' FROM w03_authlab_auth.sessions WHERE id IN ('20000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000004');
INSERT INTO w03_authlab_private.fast_sessions SELECT id,user_id,'fixture-root',1,now(),now(),now()+interval '1 hour',id='20000000-0000-4000-8000-000000000004' FROM w03_authlab_auth.sessions WHERE id IN ('20000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000004');
CREATE FUNCTION w03_authlab_public.fixture_claims(p_actor uuid,p_session uuid,p_aal text,p_anonymous boolean DEFAULT false) RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT set_config('w03.synthetic_jwt',jsonb_build_object('sub',p_actor,'session_id',p_session,'aal',p_aal,'is_anonymous',p_anonymous)::text,true)
$$;
-- Source-derived function definitions follow; the synthetic claim setter is
-- never installed outside the rolled-back laboratory.
