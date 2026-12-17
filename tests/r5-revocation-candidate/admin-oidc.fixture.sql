-- Disposable PostgreSQL r5_lab only; no real account or service connection.
CREATE SCHEMA v4_ops_private;
CREATE TABLE v4_ops_private.members(wallet text PRIMARY KEY, actor uuid NOT NULL, revision bigint NOT NULL, is_root boolean NOT NULL, active boolean NOT NULL, expires_at timestamptz);
CREATE TABLE v4_ops_private.sessions(session_id uuid PRIMARY KEY, actor uuid NOT NULL, wallet text NOT NULL, revision bigint NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE v4_ops_private.wallet_proofs(session_id uuid PRIMARY KEY, actor uuid NOT NULL, wallet text NOT NULL, verified_at timestamptz NOT NULL);
CREATE TABLE v4_ops_private.bot_bindings(wallet text PRIMARY KEY,actor uuid NOT NULL,member_revision bigint NOT NULL,telegram_id text UNIQUE NOT NULL,binding_id uuid NOT NULL DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE v4_ops_private.audit(actor uuid,wallet text,action text,target text,detail jsonb);
REVOKE ALL ON SCHEMA v4_ops_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA v4_ops_private FROM PUBLIC,anon,authenticated,service_role;
