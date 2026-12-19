#!/usr/bin/env python3
"""Render the *local-only* managed alternative to the two frozen W03 migrations.

Not a Supabase migration or deployment command. Only the existing isolated
candidate runner consumes stdout. No connection, credentials, or network.
Exact source hashes and anchors prevent silently adapting newer contracts.
"""
import hashlib
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = ROOT / "supabase" / "migrations"
SOURCES = (
    ("20261220020000_w03_v3_atomic_unsigned_purchase_intent.sql",
     "cf9fd60f85524f27d9d127c2568de42a9bfdea6683770d1858c11e6df6a9e871"),
    ("20261220030000_w03_v3_atomic_order_status_snapshot.sql",
     "9d58952cf70c89967e70acc123be822d2c238f3d8d35fd33889de171aa19f27d"),
)
SCHEMA = "w03_managed_auth_private"
WRITER = "w03_v3_buyer_writer"
READER = "w03_v3_status_reader"

# These checks are about the local synthetic role model, never a cloud snapshot.
PREFLIGHT = r"""
DO $managed_guard$
BEGIN
 IF current_user <> 'postgres' OR session_user <> 'postgres'
 OR current_database() <> 'postgres'
 OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user
               AND NOT rolsuper AND rolcreaterole AND rolbypassrls)
 OR NOT has_schema_privilege(current_user,'auth','USAGE')
 OR has_schema_privilege(current_user,'auth','USAGE WITH GRANT OPTION')
 OR has_column_privilege(current_user,'auth.users','id','UPDATE WITH GRANT OPTION')
 OR has_column_privilege(current_user,'auth.sessions','id','UPDATE WITH GRANT OPTION')
 OR NOT has_column_privilege(current_user,'auth.users','id','UPDATE')
 OR NOT has_column_privilege(current_user,'auth.sessions','id','UPDATE')
 OR to_regnamespace('w03_managed_auth_private') IS NOT NULL
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('w03_v3_buyer_writer','w03_v3_status_reader'))
 THEN RAISE EXCEPTION 'W03 managed: incompatible restricted fixture or existing installation'; END IF;
END $managed_guard$;
CREATE SCHEMA w03_managed_auth_private;
REVOKE ALL ON SCHEMA w03_managed_auth_private FROM PUBLIC,anon,authenticated,service_role,authenticator;
"""

def once(body: str, old: str, new: str) -> str:
    if body.count(old) != 1:
        raise ValueError(f"Frozen anchor count changed: {old[:100]}")
    return body.replace(old, new, 1)

def helper(role: str, name: str, lock: str) -> str:
    # Return zero rows on denial; one row with nullable native_exp otherwise.
    # SQL row locks are held in the outer transaction, even after return.
    return f"""
CREATE FUNCTION {SCHEMA}.{name}(a uuid,s uuid,level text,token_exp timestamptz)
RETURNS TABLE(native_exp timestamptz) LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path='' AS $auth_lock$
BEGIN
 IF current_setting('transaction_isolation') <> 'read committed'
 OR a IS NULL OR s IS NULL OR level IS NULL OR level NOT IN ('aal1','aal2')
 OR token_exp IS NULL OR NOT isfinite(token_exp) OR token_exp<=clock_timestamp()
 THEN RETURN; END IF;
 PERFORM 1 FROM auth.users u WHERE u.id=a AND u.is_anonymous IS TRUE FOR {lock};
 IF NOT FOUND THEN RETURN; END IF;
 SELECT x.not_after INTO native_exp FROM auth.sessions x
 WHERE x.id=s AND x.user_id=a AND x.aal::text=level FOR SHARE;
 IF NOT FOUND OR token_exp<=clock_timestamp()
 OR (native_exp IS NOT NULL AND native_exp<=clock_timestamp())
 THEN RETURN; END IF;
 RETURN NEXT;
END $auth_lock$;
REVOKE ALL ON FUNCTION {SCHEMA}.{name}(uuid,uuid,text,timestamptz)
 FROM PUBLIC,anon,authenticated,service_role,authenticator;
GRANT USAGE ON SCHEMA {SCHEMA} TO {role};
GRANT EXECUTE ON FUNCTION {SCHEMA}.{name}(uuid,uuid,text,timestamptz) TO {role};
"""

def adapt(body: str, role: str, name: str, lock: str, writer: bool) -> str:
    # Only the native ACL/lock path and ownership bootstrap are replaced.
    # The original app table/column checks, all business clauses and RLS are retained.
    body = once(body, "BEGIN;\n", "")
    tail = "commit;" if writer else "COMMIT;"
    if not body.rstrip().endswith(tail):
        raise ValueError("Unexpected transaction boundary")
    body = body.rstrip()[:-len(tail)] + "\n"
    body = once(body, "grant usage on schema auth,private,public", "grant usage on schema private,public")
    body = once(body, f"grant select(id,is_anonymous) on auth.users to {role};\n", "")
    body = once(body, f"grant select(id,user_id,aal,not_after) on auth.sessions to {role};\n", "")
    marker = f"create role {role} nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;"
    body = once(body, marker, marker + "\n" + helper(role, name, lock))
    if writer:
        body = once(body, "\n ('auth.users','id'),('auth.sessions','id'),('private.wallet_identities','id'),",
                    "\n ('private.wallet_identities','id'),")
    body = once(body, "  ('auth.users',ARRAY['id','is_anonymous']::text[],'id'),\n"
                      "  ('auth.sessions',ARRAY['id','user_id','aal','not_after']::text[],'id'),\n", "")
    prior = (" perform 1 from auth.users u where u.id=a and u.is_anonymous is true for "
             + lock.lower() + ";\n"
             " if not found then return denied; end if;\n"
             " select x.not_after into native_exp from auth.sessions x\n"
             " where x.id=s and x.user_id=a and x.aal::text=level for share;\n"
             " if not found then return denied; end if;")
    body = once(body, prior,
                f" select h.native_exp into native_exp from {SCHEMA}.{name}(a,s,level,token_exp) h;\n"
                " if not found then return denied; end if;")
    # Remove the individual ALTER OWNERs; ACL and comments are made by the
    # original creating installer before transfer. No runtime operation in
    # this transaction relies on a temporary owner or temporary membership.
    lines = body.splitlines(keepends=True)
    owner_lines = [line for line in lines if line.startswith("alter function ") and line.rstrip().endswith(f"owner to {role};")]
    if len(owner_lines) != (3 if writer else 1):
        raise ValueError("Unexpected ownership statements")
    for line in owner_lines:
        body = once(body, line, "")
    schemas = "public,w03_v3_buyer_private" if writer else "public"
    body += f"""
-- PG17 automatic creator grant is ADMIN-only. Make a separate, installer-
-- granted temporary SET membership; leave the bootstrap membership unchanged.
GRANT {role} TO postgres WITH SET TRUE, INHERIT FALSE GRANTED BY postgres;
GRANT CREATE ON SCHEMA {schemas} TO {role};
"""
    body += "".join(owner_lines)
    body += f"""REVOKE CREATE ON SCHEMA {schemas} FROM {role};
REVOKE {role} FROM postgres GRANTED BY postgres;
"""
    return body

FINAL_ACL = r"""
DO $managed_acl$
DECLARE role_name text; f regprocedure; p record; c record; t regclass;
BEGIN
 FOR role_name IN SELECT unnest(ARRAY['w03_v3_buyer_writer','w03_v3_status_reader']) LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name AND NOT
     (rolsuper OR rolcreaterole OR rolcreatedb OR rolcanlogin OR rolinherit OR rolreplication OR rolbypassrls))
   OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname=role_name)
   OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
     JOIN pg_roles b ON b.oid=m.member WHERE r.rolname=role_name
     AND (b.rolname<>'postgres' OR NOT m.admin_option OR m.set_option OR m.inherit_option))
   OR pg_has_role('postgres',role_name,'SET') OR pg_has_role('postgres',role_name,'USAGE')
   OR has_schema_privilege(role_name,'public','CREATE')
   OR has_schema_privilege(role_name,'private','CREATE')
   OR has_schema_privilege(role_name,'auth','USAGE,CREATE')
   OR has_schema_privilege(role_name,'w03_managed_auth_private','CREATE')
   OR has_schema_privilege(role_name,'w03_v3_buyer_private','CREATE')
  THEN RAISE EXCEPTION 'W03 managed: unexpected role or schema ACL'; END IF;
  FOREACH t IN ARRAY ARRAY['auth.users'::regclass,'auth.sessions'::regclass] LOOP
   IF has_table_privilege(role_name,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_any_column_privilege(role_name,t,'SELECT,INSERT,UPDATE,REFERENCES')
    OR EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=t AND
        (SELECT oid FROM pg_roles WHERE rolname=role_name)=ANY(polroles))
   THEN RAISE EXCEPTION 'W03 managed: direct native Auth privilege'; END IF;
  END LOOP;
 END LOOP;
 FOR p IN SELECT * FROM (VALUES
  ('w03_managed_auth_private.writer_admit(uuid,uuid,text,timestamptz)','w03_v3_buyer_writer','w03_v3_status_reader'),
  ('w03_managed_auth_private.reader_admit(uuid,uuid,text,timestamptz)','w03_v3_status_reader','w03_v3_buyer_writer')
 ) x(sig,allowed,denied) LOOP
  f:=p.sig::regprocedure;
  IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND proowner=(SELECT oid FROM pg_roles WHERE rolname='postgres')
      AND prosecdef AND provolatile='v' AND proconfig=ARRAY['search_path=""'])
   OR NOT has_function_privilege(p.allowed,f,'EXECUTE')
   OR has_function_privilege(p.denied,f,'EXECUTE')
   OR EXISTS(SELECT 1 FROM pg_proc q CROSS JOIN LATERAL aclexplode(coalesce(q.proacl,acldefault('f',q.proowner))) a
      WHERE q.oid=f AND a.privilege_type='EXECUTE' AND
       (a.grantee NOT IN (q.proowner,(SELECT oid FROM pg_roles WHERE rolname=p.allowed))
        OR (a.grantee<>q.proowner AND a.is_grantable)))
   OR EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role','authenticator']) u(role)
      WHERE has_schema_privilege(u.role,'w03_managed_auth_private','USAGE')
      OR has_function_privilege(u.role,f,'EXECUTE'))
  THEN RAISE EXCEPTION 'W03 managed: helper privilege/owner invariant'; END IF;
 END LOOP;
 -- Business RPCs remain owned by the low-privilege roles, never by the helper owner.
 FOR p IN SELECT * FROM (VALUES
  ('public.w03_v3_catalog_snapshot(uuid)','w03_v3_buyer_writer'),
  ('public.w03_v3_prepare_unsigned(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,numeric,numeric,bigint,text)','w03_v3_buyer_writer'),
  ('public.w03_v3_order_status_snapshot(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,text,numeric)','w03_v3_status_reader')
 ) x(sig,owner_name) LOOP
  f:=p.sig::regprocedure;
  IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=f AND prosecdef
       AND proowner=(SELECT oid FROM pg_roles WHERE rolname=p.owner_name))
   OR NOT has_function_privilege('service_role',f,'EXECUTE')
   OR has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('authenticated',f,'EXECUTE')
   OR EXISTS(SELECT 1 FROM pg_proc q CROSS JOIN LATERAL aclexplode(coalesce(q.proacl,acldefault('f',q.proowner))) a
     WHERE q.oid=f AND a.privilege_type='EXECUTE'
     AND (a.grantee NOT IN (q.proowner,(SELECT oid FROM pg_roles WHERE rolname='service_role'))
       OR (a.grantee<>q.proowner AND a.is_grantable)))
  THEN RAISE EXCEPTION 'W03 managed: business RPC privilege/owner invariant'; END IF;
 END LOOP;
END $managed_acl$;
"""

def render() -> str:
    bodies = []
    for name, digest in SOURCES:
        raw = (MIGRATIONS / name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError(f"Frozen migration changed: {name}")
        bodies.append(raw.decode("utf-8"))
    return ("-- Local disposable candidate ONLY; never use as a deployment migration.\n"
            "BEGIN;\nSET LOCAL search_path=pg_catalog;\n" + PREFLIGHT
            + adapt(bodies[0], WRITER, "writer_admit", "NO KEY UPDATE", True)
            + adapt(bodies[1], READER, "reader_admit", "SHARE", False)
            + FINAL_ACL + "COMMIT;\n")

if __name__ == "__main__":
    if len(sys.argv) != 1:
        raise SystemExit("No options: local fixture stdout only")
    sys.stdout.write(render())
