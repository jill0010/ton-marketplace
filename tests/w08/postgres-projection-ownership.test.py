"""Offline PostgreSQL 17.11 only. Own disposable loopback cluster, no external DSN."""
import os
import socket
import secrets
import subprocess
import tempfile
from pathlib import Path
import psycopg2

review = (Path(__file__).resolve().parents[2] / "supabase/operations/w08-staging-catalog-projection.sql").read_text()
assert review.startswith("-- W08-B3 isolated review only") and review.endswith("ROLLBACK;\n")
assert "COMMIT;" not in review.upper()
schema = """
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA w04_official_private;
CREATE SCHEMA w07_private;
CREATE SCHEMA w08_private;
CREATE SCHEMA v4_channel_admin_private;
CREATE TABLE public.products(id uuid);
CREATE TABLE public.v4_offchain_channels(chat_id bigint, username text);
CREATE TABLE public.telegram_nft_collection_allowlist(asset_type text,network text,collection_address text,enabled boolean,verified_at timestamptz);
CREATE TABLE v4_channel_admin_private.asset_intake(id uuid,withdrawn_at timestamptz,username text);
CREATE TABLE v4_channel_admin_private.asset_manual_publication(intake_id uuid);
CREATE TABLE w07_private.orders(product_id uuid);
CREATE TABLE w04_official_private.approved_sale_right(asset_key text,grant_id uuid,kind text,public_handle text,expires_at timestamptz);
CREATE TABLE w04_official_private.evidence(asset_key text,sale_right_until timestamptz,verified_until timestamptz);
CREATE TABLE w04_official_private.listing_revision(asset_key text);
CREATE TABLE w04_official_private.official_catalog(asset_key text,product_id uuid,kind text,name text,description text,version bigint,price_mode text,price_units text,published_at timestamptz,grant_id uuid);
CREATE TABLE w04_official_private.ownership_observation(asset_key text,scope text,source text,observed_at timestamptz,gift_slug text,gift_title text);
CREATE TABLE w04_official_private.drafts(asset_key text,identity text,verification_ref text,sale_right_ref text,version bigint);
CREATE TABLE w04_official_private.commercial(asset_key text,draft_version bigint,media_ref text,name text);
CREATE TABLE w04_official_private.listing_hold(asset_key text,public_handle text,version bigint,phase text);
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
"""
# Only the pre-existing relation/column and invoker signatures. Never mint a release.
for name in ("current_listing_revision(text)", "active_published_grant(text)", "published_grant_ready(text,uuid)",
             "publication_ready(text)", "scope_valid(w04_official_private.approved_sale_right)",
             "scope_json(w04_official_private.approved_sale_right)", "identity(w04_official_private.evidence)",
             "check_inventory(w04_official_private.evidence)", "w08_private.catalog(jsonb)", "w08_private.eligible(text)",
             "w07_private.route(uuid)"):
    fn = name if name.startswith(("w07_", "w08_")) else "w04_official_private." + name
    schema += f"CREATE FUNCTION {fn} RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb';\n"
for line in schema.splitlines():
    if line.startswith("CREATE TABLE "):
        schema += "ALTER TABLE " + line.split()[2].split("(")[0] + " ENABLE ROW LEVEL SECURITY;\n"

def rehearse(connect, operator_password):
    # Bootstrap only provisions an isolated ordinary installer, then disconnects.
    bootstrap = connect("fixture_init")
    bootstrap.autocommit = True
    with bootstrap.cursor() as c:
        c.execute("CREATE USER fixture_operator CREATEROLE NOSUPERUSER NOBYPASSRLS NOCREATEDB PASSWORD %s", (operator_password,))
        c.execute("GRANT CREATE ON DATABASE postgres TO fixture_operator")
        c.execute("GRANT CREATE ON SCHEMA public TO fixture_operator")
    bootstrap.close()
    db = connect("fixture_operator")
    observer = connect("fixture_operator")
    db.autocommit = observer.autocommit = True
    cur = db.cursor()
    def row(statement):
        cur.execute(statement)
        return cur.fetchone()
    def check(label, passed):
        assert passed, label
        print("PASS", label)
    check("PG17 non-super, no bypass or self-inheritance", row("""
     SELECT current_user=session_user AND current_user='fixture_operator' AND NOT rolsuper
       AND NOT rolbypassrls AND rolcreaterole AND current_setting('server_version_num')='170011'
       AND current_setting('createrole_self_grant')='' AND inet_server_addr()='127.0.0.1'::inet
     FROM pg_roles WHERE rolname=current_user""")== (True,))
    cur.execute(schema)
    # A second connection compares role graph + object/column ACL + defaults + policies.
    def snapshot(conn):
        with conn.cursor() as c:
            out=[]
            for query in ("SELECT oid,rolname,rolsuper,rolinherit,rolcanlogin,rolbypassrls,rolcreaterole FROM pg_roles",
                          "SELECT * FROM pg_auth_members","SELECT oid,nspname,nspowner,nspacl FROM pg_namespace",
                          "SELECT oid,relowner,relacl,relrowsecurity FROM pg_class WHERE relkind IN ('r','p','v')",
                          "SELECT attrelid,attnum,attacl FROM pg_attribute WHERE attacl IS NOT NULL",
                          "SELECT oid,proowner,proacl FROM pg_proc", "SELECT * FROM pg_default_acl",
                          "SELECT oid,polrelid,polroles,polqual::text FROM pg_policy"):
                c.execute(query)
                out.append(sorted(c.fetchall()))
        return out
    baseline = snapshot(observer)
    def clean(label):
        check(label + " fully rolled back", snapshot(observer)==baseline and snapshot(db)==baseline
              and row("SELECT to_regnamespace('w08_staging') IS NULL")== (True,))
    cur.execute(review)
    clean("original candidate script")
    # Inspect before the same closing ROLLBACK, without replacing it by a commit.
    open_sql = review.removesuffix("ROLLBACK;\n")
    cur.execute(open_sql)
    check("no transient rights visible to another connection", snapshot(observer)==baseline)
    check("two NOLOGIN roles, no bypass or inheritance", row("""
      SELECT count(*),bool_and(NOT (rolsuper OR rolinherit OR rolcanlogin OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
      FROM pg_roles WHERE rolname IN ('w08_staging_projection','w08_staging_reader')""")== (2,True))
    check("two original ADMIN-only rows, no indirect SET or USAGE", row("""
      SELECT count(*),bool_and(member=current_user::regrole AND admin_option AND NOT inherit_option AND NOT set_option
       AND NOT pg_has_role(current_user,roleid,'SET, USAGE')) FROM pg_auth_members
      WHERE roleid IN ('w08_staging_projection'::regrole,'w08_staging_reader'::regrole)""")== (2,True))
    check("CREATE revoked on both roles", row("""SELECT bool_and(NOT has_schema_privilege(oid,'w08_staging','CREATE'))
      FROM pg_roles WHERE rolname IN ('w08_staging_projection','w08_staging_reader')""")== (True,))
    check("function owned by isolated projection, pinned search_path and RLS", row("""
      SELECT proowner::regrole::text,prosecdef,proconfig FROM pg_proc WHERE oid='w08_staging.catalog()'::regprocedure
    """)== ('w08_staging_projection',True,['search_path=""','row_security=on']))
    check("only reader EXECUTE, no grant option or PUBLIC", row("""
      SELECT has_function_privilege('w08_staging_reader',p.oid,'EXECUTE')
       AND NOT has_function_privilege('w08_staging_reader',p.oid,'EXECUTE WITH GRANT OPTION')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
      FROM pg_proc p WHERE oid='w08_staging.catalog()'::regprocedure""")== (True,))
    check("all 15 relation ACLs closed to reader; RLS on and distinct owners",row("""
      SELECT count(*),bool_and(relrowsecurity AND relowner<>'w08_staging_projection'::regrole
       AND NOT has_any_column_privilege('w08_staging_reader',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
       AND NOT has_table_privilege('w08_staging_reader',c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN'))
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE relkind='r'
      AND nspname IN ('public','w08_staging','w04_official_private','w07_private','v4_channel_admin_private')
    """)== (15,True))
    check("14 policies; no release; reader cannot query orders or customer columns",row("""
      SELECT count(*),(SELECT count(*) FROM w08_staging.release),
       has_column_privilege('w08_staging_projection','w07_private.orders','product_id','SELECT'),
       has_column_privilege('w08_staging_projection','w04_official_private.drafts','asset_key','UPDATE')
      FROM pg_policy WHERE polroles=ARRAY['w08_staging_projection'::regrole::oid]""")== (14,0,True,False))
    body = row("SELECT prosrc FROM pg_proc WHERE oid='w08_staging.catalog()'::regprocedure")[0]
    assert "w08.policy_digest" not in body
    digest = "DO $check$ BEGIN " + body[body.index(" IF (SELECT encode(sha256"):body.index(" -- A filtered-out conflict")] + " END $check$;"
    cur.execute(digest)
    check("inline digest agrees with installed policies",True)
    cur.execute("ALTER POLICY b3_release ON w08_staging.release USING (false)")
    def reject(label,statement,code,message):
        try:
            cur.execute(statement)
        except psycopg2.Error as e:
            check(label+' '+e.pgcode,e.pgcode==code and message in e.diag.message_primary)
        else:
            raise AssertionError("unexpected acceptance "+label)
        finally:
            cur.execute("ROLLBACK")
        clean(label)
    reject("policy drift",digest,"P0001","W08_HOLD")
    def insert(marker,extra):
        assert open_sql.count(marker)==1
        return open_sql.replace(marker,extra+"\n"+marker)
    gate="-- Bind the installed predicates"
    transfer="ALTER FUNCTION w08_staging.catalog() OWNER"
    revoke="REVOKE w08_staging_projection FROM"
    reject("failure after grant",insert(transfer,"RAISE EXCEPTION 'TEST_ABORT';"),"P0001","TEST_ABORT")
    reject("failure after owner change",insert(revoke,"RAISE EXCEPTION 'TEST_ABORT';"),"P0001","TEST_ABORT")
    reject("no SET option",open_sql.replace("SET TRUE GRANTED BY","SET FALSE GRANTED BY"),"42501","must be able to SET ROLE")
    reject("missing schema CREATE",open_sql.replace("GRANT CREATE ON SCHEMA w08_staging TO w08_staging_projection;",""),"42501","permission denied for schema")
    reject("unexpected preexisting SET",insert(gate,"GRANT w08_staging_projection TO CURRENT_USER WITH SET TRUE;"),"P0001","W08_INSTALL_HOLD")
    reject("residual SET",open_sql.replace("REVOKE w08_staging_projection FROM CURRENT_USER GRANTED BY CURRENT_USER RESTRICT;",""),"P0001","W08_OWNER_RESTORE_HOLD")
    reject("residual CREATE",open_sql.replace("REVOKE CREATE ON SCHEMA w08_staging FROM w08_staging_projection RESTRICT;",""),"P0001","W08_OWNER_RESTORE_HOLD")
    reject("default function ACL",insert(gate,"ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO w08_staging_reader WITH GRANT OPTION;"),"P0001","W08_OWNER_RESTORE_HOLD")
    reject("missing dependency RLS",insert(gate,"CREATE TABLE public.extra(id int); CREATE POLICY unexpected ON public.extra FOR SELECT TO w08_staging_projection USING (false);"),"P0001","W08_INSTALL_HOLD")
    reject("unexpected MAINTAIN",insert(gate,"GRANT MAINTAIN ON public.products TO w08_staging_reader;"),"P0001","W08_READER_ACL_HOLD")
    reject("inherited PUBLIC column ACL",insert(gate,"GRANT SELECT(id) ON public.products TO PUBLIC;"),"P0001","W08_READER_ACL_HOLD")
    reject("unexpected reader execute",insert(gate,"GRANT EXECUTE ON FUNCTION w08_private.eligible(text) TO w08_staging_reader;"),"P0001","W08_READER_ACL_HOLD")
    check("no role switch",row("SELECT current_user=session_user AND current_user='fixture_operator'")== (True,))
    observer.close()
    db.close()

if __name__=="__main__":
    if not __debug__ or os.geteuid()==0:
        raise SystemExit("Run unoptimized as a non-root user")
    env={k:os.environ[k] for k in ("PATH","HOME","LD_LIBRARY_PATH") if k in os.environ}
    def pg(*cmd):
        subprocess.run(cmd,check=True,env=env,stdout=subprocess.DEVNULL)
    with tempfile.TemporaryDirectory(prefix="w08-b3-") as tmp:
        root=Path(tmp)/"db"
        passwords={who:secrets.token_urlsafe(32) for who in ("fixture_operator","fixture_init")}
        initial=Path(tmp)/"init-pass"
        initial.write_text(passwords["fixture_init"]+"\n")
        pg("initdb","--pwfile",initial,"-D",root,"-U","fixture_init","--auth-local=reject","--auth-host=reject","--locale=C","-E","UTF8","--no-sync")
        initial.unlink()
        (root/"pg_hba.conf").write_text("host postgres fixture_init,fixture_operator 127.0.0.1/32 scram-sha-256\nhost all all all reject\n")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0))
            port=sock.getsockname()[1]
        pg("pg_ctl","-D",root,"-l",Path(tmp)/"local.log","-o",f"-h 127.0.0.1 -p {port} -k ''","-w","start")
        try:
            def connect(who):
                return psycopg2.connect(host="127.0.0.1",port=port,user=who,password=passwords[who],dbname="postgres",sslmode="disable",connect_timeout=3)
            rehearse(connect,passwords["fixture_operator"])
        finally:
            pg("pg_ctl","-D",root,"-m","fast","-w","stop")
