-- Disposable PostgreSQL r5_lab only; no real account or service connection.
CREATE SCHEMA v4_ops_private;
CREATE TABLE v4_ops_private.members(wallet text PRIMARY KEY, actor uuid NOT NULL, revision bigint NOT NULL, is_root boolean NOT NULL, active boolean NOT NULL, expires_at timestamptz, scopes text[] NOT NULL DEFAULT '{}');
CREATE TABLE v4_ops_private.sessions(session_id uuid PRIMARY KEY, actor uuid NOT NULL, wallet text NOT NULL, revision bigint NOT NULL, expires_at timestamptz NOT NULL);
CREATE TABLE v4_ops_private.wallet_proofs(session_id uuid PRIMARY KEY, actor uuid NOT NULL, wallet text NOT NULL, verified_at timestamptz NOT NULL);
CREATE TABLE v4_ops_private.bot_bindings(wallet text PRIMARY KEY,actor uuid NOT NULL,member_revision bigint NOT NULL,telegram_id text UNIQUE NOT NULL,binding_id uuid NOT NULL DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE v4_ops_private.audit(actor uuid,wallet text,action text,target text,detail jsonb);
CREATE TABLE v4_ops_private.tasks(id uuid PRIMARY KEY,revision bigint NOT NULL,archived_at timestamptz,state text NOT NULL,source_active boolean,priority integer NOT NULL,assignee text,module text NOT NULL);
CREATE TABLE v4_ops_private.bot_notices(id uuid PRIMARY KEY,lease uuid NOT NULL,status text NOT NULL,attempted_at timestamptz NOT NULL,binding_id uuid NOT NULL,task_id uuid NOT NULL,task_revision bigint NOT NULL,kind text NOT NULL);
CREATE TABLE v4_ops_private.bot_policy(singleton boolean PRIMARY KEY,internal_enabled boolean NOT NULL);
CREATE TABLE v4_ops_private.bot_health(kind text PRIMARY KEY,healthy boolean NOT NULL,checked_at timestamptz NOT NULL);
REVOKE ALL ON SCHEMA v4_ops_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA v4_ops_private FROM PUBLIC,anon,authenticated,service_role;
