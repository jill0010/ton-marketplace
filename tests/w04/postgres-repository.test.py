"""Only a disposable local PostgreSQL database, using existing psql harness style.
Synthetic native AAL2 root branch with exact P3 source, not actual Auth/API proof.
"""
import os, re, json, subprocess, time, sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

if (os.getenv("PGHOST"), os.getenv("PGDATABASE"), os.getenv("PGUSER")) != ("127.0.0.1", "w04_draft_test", "postgres") or any(os.getenv(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-W04 isolated fixture")
root=Path(__file__).resolve().parents[2]
ops=root/"supabase/operations"
def run(q, ok=True, app="w04-test", expected_error=None):
    p=subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-c",q],env={**os.environ,"PGAPPNAME":app,"PGOPTIONS":"-c statement_timeout=10000 -c lock_timeout=5000"},capture_output=True,text=True,timeout=15)
    if (p.returncode==0)!=ok: raise AssertionError(p.stderr[:800] or "unexpected result "+p.stdout[:300])
    if expected_error is not None and expected_error not in p.stderr: raise AssertionError("unexpected rejection category: "+p.stderr[:800])
    return p.stdout.strip()
def req(v,label):
    if not v: raise AssertionError(label)
    print("PASS",label,flush=True)
def exact(file,name):
    hits=re.findall(r"(CREATE (?:OR REPLACE )?FUNCTION "+re.escape(name)+r"\(.*?\$fn\$;)",(ops/file).read_text(),re.S|re.I)
    assert len(hits)==1
    return hits[0]
actor="11111111-1111-4111-8111-111111111111"; sid="22222222-2222-4222-8222-222222222222"
root_fn=exact("v4-admin-center-legacy-root-access.sql","public.v4_ops_legacy_root_access")
root_fn=re.sub(r"(auth.uid\(\) IS DISTINCT FROM )'[0-9a-f-]{36}'::uuid",rf"\g<1>'{actor}'::uuid",root_fn)
# Focus-only activation review: actual PostgreSQL and managed CREATEROLE
# analogue; source root tables/helpers are reused, no historical seed or live data.
if sys.argv[1:]==["--activation-review"]:
    installer="w04_activation_fixture_installer"
    prefix=f"SET SESSION AUTHORIZATION {installer};"
    base=(ops/"v4-admin-center.sql").read_text()
    formal=(ops/"v4-admin-center-formal-mfa.sql").read_text()
    def table(text,name):
        hits=re.findall(r"(CREATE TABLE "+re.escape(name)+r"\(.*?\n\);)",text,re.S)
        assert len(hits)==1,name
        return hits[0]
    # In a fresh isolated database; roles are disposable and no existing
    # baseline or historical P3/P4/74-group regression is rerun.
    run(f"""CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role BYPASSRLS;
    CREATE ROLE {installer} NOLOGIN NOINHERIT CREATEROLE BYPASSRLS;
    GRANT CREATE ON DATABASE w04_draft_test TO {installer};
    GRANT USAGE,CREATE ON SCHEMA public TO {installer};""")
    root_tables="\n".join(table(base,"v4_ops_private."+n) for n in ["root_config","members","invites","sessions","audit"])
    proof_tables="\n".join(table(formal,"v4_ops_private."+n) for n in ["wallet_challenges","wallet_proofs"])
    root_authorize=re.findall(r"(CREATE FUNCTION w04_official_private\.authorize\(\).*?\$\$;)",(ops/"w04-official-draft-repository.sql").read_text(),re.S)
    assert len(root_authorize)==1
    pairs={"draft":["authorize()","read_publication_batch(text[])","upload_and_publish_batch(jsonb)","resolve_upload_identifiers(jsonb)"],"proof":["proof_scope(text)","record_ownership(jsonb)","proof_scope_for_upload(text)"],"review":["approve_admission(jsonb)","read_review_status(text)","revoke_admission(text,uuid,text)"]}
    grants=[]
    for k,fns in pairs.items():
        role="w04_official_"+k+"_caller"
        grants.append(f"CREATE ROLE {role} NOLOGIN NOINHERIT; GRANT USAGE ON SCHEMA w04_official_private TO {role};")
        for fn in fns:
            if fn!="authorize()":
                grants.append(f"CREATE FUNCTION w04_official_private.{fn} RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$SELECT true$$;")
            grants.append(f"REVOKE ALL ON FUNCTION w04_official_private.{fn} FROM PUBLIC,anon,authenticated,service_role; GRANT EXECUTE ON FUNCTION w04_official_private.{fn} TO {role};")
    run(prefix+"""CREATE SCHEMA auth;CREATE SCHEMA v4_ops_private;CREATE SCHEMA w04_official_private;
    CREATE TABLE auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT current_setting('request.jwt.claims',true)::jsonb$$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT (auth.jwt()->>'sub')::uuid$$;
    """+root_tables+proof_tables+"""
    CREATE TABLE v4_ops_private.fast_sessions(session_id uuid primary key,actor uuid,wallet text,revision bigint,wallet_only boolean,hard_expires_at timestamptz,last_active_at timestamptz);
    CREATE TABLE v4_ops_private.wallet_login_policy(singleton boolean,enabled boolean,wallet_only boolean);
    CREATE TABLE v4_ops_private.fast_session_policy(singleton boolean,enabled boolean);
    CREATE TABLE v4_ops_private.wallet_step_policy(singleton boolean,mode text);
    CREATE FUNCTION v4_ops_private.member_for_session() RETURNS v4_ops_private.members LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'fast fixture denied'; END$$;
    CREATE FUNCTION v4_ops_private.member_for_basic_session() RETURNS v4_ops_private.members LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'fast fixture denied'; END$$;
    CREATE FUNCTION public.v4_ops_legacy_wallet_admission(boolean) RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
    REVOKE ALL ON FUNCTION public.v4_ops_legacy_wallet_admission(boolean) FROM PUBLIC;
    """+exact("v4-admin-center-wallet-only.sql","v4_ops_private.auth_session")+exact("v4-admin-center-formal-mfa.sql","v4_ops_private.formal_session")+exact("v4-admin-center-formal-mfa.sql","v4_ops_private.proved_wallet")+exact("v4-admin-center-fast-session.sql","v4_ops_private.recent_native_totp")+root_fn+
    """REVOKE ALL ON FUNCTION public.v4_ops_legacy_root_access(boolean) FROM PUBLIC,anon,authenticated,service_role;
    CREATE TABLE w04_official_private.unchanged_fixture(id int); ALTER TABLE w04_official_private.unchanged_fixture ENABLE ROW LEVEL SECURITY;
    INSERT INTO w04_official_private.unchanged_fixture VALUES(7);"""+root_authorize[0]+"\n".join(grants)+
    f"INSERT INTO auth.sessions VALUES('{sid}','{actor}',clock_timestamp()+interval '10 minutes');")
    review=(ops/"w04-official-upload-activation-review.sql").read_text()
    assert review.strip().endswith("ROLLBACK;") and not re.search(r"^COMMIT;",review,re.M)
    now=int(time.time())
    wallet="0:"+"2"*64
    claims={"sub":actor,"session_id":sid,"role":"authenticated","aal":"aal2","is_anonymous":False,"exp":now+300,"amr":[{"method":"totp","timestamp":now}]}
    evidence={"actor":actor,"session_id":sid,"wallet":wallet,"wallet_version":"V4R2","permit_id":"3"*64,"proof_at":now,"issued_at":now-1,"expires_at":now+250}
    def input_sql(c=claims,e=evidence):
        # Synthetic evidence ONLY here; actual signature verification is exercised
        # by the pinned separate activation proof test, not invented live evidence.
        return prefix+"SELECT set_config('request.jwt.claims',$fixture$"+json.dumps(c)+"$fixture$,false);SELECT set_config('w04.activation_verified_evidence',$fixture$"+json.dumps(e)+"$fixture$,false);"
    empty="""SELECT NOT EXISTS(SELECT 1 FROM v4_ops_private.root_config)
     AND NOT EXISTS(SELECT 1 FROM v4_ops_private.members)
     AND NOT EXISTS(SELECT 1 FROM v4_ops_private.wallet_proofs)
     AND NOT EXISTS(SELECT 1 FROM v4_ops_private.audit)
     AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname LIKE 'w04_official_%_backend')
     AND (SELECT id FROM w04_official_private.unchanged_fixture)=7
     AND (SELECT last_value=1 AND NOT is_called FROM v4_ops_private.audit_id_seq)"""
    run(input_sql()+review);req(run(empty)=="t","activation: root/proof/3 managed role paths/audit sequence exact transaction rollback")
    for c,e,err in [(dict(claims,aal="aal1"),evidence,"W04_ACTIVATION_NATIVE"),(dict(claims,sub="33333333-3333-4333-8333-333333333333"),evidence,"W04_ACTIVATION_NATIVE"),(dict(claims,amr=[]),evidence,"W04_ACTIVATION_NATIVE"),(claims,dict(evidence,expires_at=now-1),"W04_ACTIVATION_PROOF")]:
        run(input_sql(c,e)+review,False,expected_error=err);assert run(empty)=="t"
    req(True,"activation: wrong target/AAL1/stale native MFA/expired proof reject without any delta")
    run(prefix+"GRANT EXECUTE ON FUNCTION w04_official_private.authorize() TO anon;")
    run(input_sql()+review,False,expected_error="W04_ACTIVATION_ACL")
    run(prefix+"REVOKE EXECUTE ON FUNCTION w04_official_private.authorize() FROM anon;")
    req(run(empty)=="t","activation: unexpected ACL HOLD without any delta")
    run(input_sql()+review.replace("END $activate$;","RAISE EXCEPTION 'FIXTURE_LATE_FAILURE'; END $activate$;"),False,expected_error="FIXTURE_LATE_FAILURE")
    req(run(empty)=="t","activation: late failure rolls back root, proof, roles, membership edges, audit row and identity sequence")
    # Only this synthetic loopback fixture may emulate commit; review artifact
    # remains ROLLBACK and its hard target guard remains in place.
    run(input_sql()+review.replace("ROLLBACK;","COMMIT;"))
    req(run("""BEGIN READ ONLY; SELECT (SELECT count(*) FROM v4_ops_private.root_config WHERE activated)=1
     AND (SELECT count(*) FROM v4_ops_private.members WHERE active AND is_root)=1
     AND NOT EXISTS(SELECT 1 FROM v4_ops_private.wallet_proofs)
     AND (SELECT count(*) FROM v4_ops_private.audit WHERE action='w04_root_activated')=1
     AND (SELECT count(*) FROM pg_roles WHERE rolname LIKE 'w04_official_%_backend' AND NOT rolcanlogin AND NOT rolinherit)=3
     AND (SELECT last_value=2 AND NOT is_called FROM v4_ops_private.audit_id_seq);""")=="t","activation: synthetic commit + separate read-only exact delta, no persistent proof or LOGIN")
    run(input_sql()+review,False,expected_error="W04_ACTIVATION_ALREADY_INITIALIZED")
    req(True,"activation: one-time review refuses repeat initialization")
    # Verify session_user and actual SET LOCAL ROLE paths under synthetic
    # LOGIN changes only in an uncommitted isolated txn; no passwords/TLS here.
    for k,fns in pairs.items():
        b="w04_official_"+k+"_backend";caller="w04_official_"+k+"_caller"
        selected="authorize()" if k=="draft" else ("proof_scope('fixture')" if k=="proof" else "read_review_status('fixture')")
        q=f"BEGIN;ALTER ROLE {b} LOGIN;SELECT set_config('request.jwt.claims',$fixture$"+json.dumps(claims)+f"$fixture$,true);SET SESSION AUTHORIZATION {b};SET LOCAL ROLE {caller};SELECT session_user='{b}' AND current_user='{caller}' AND w04_official_private.{selected};"
        assert run(q)=="t"
        cross="review" if k!="review" else "draft"
        run(f"BEGIN;SET SESSION AUTHORIZATION {b};SET LOCAL ROLE w04_official_{cross}_caller;",False,expected_error="permission denied to set role")
    req(run("SELECT count(*)=3 FROM pg_roles WHERE rolname LIKE 'w04_official_%_backend' AND NOT rolcanlogin")=="t","activation: all three synthetic session_user/SET LOCAL ROLE paths pass, cross SET denied, LOGIN rolled back")
    # Exact inverse of privileges (retain activation history, close root and
    # keep one-time config), emulated only in disposable transaction.
    q=prefix+"BEGIN;"+f"SELECT set_config('request.jwt.claims',$f${json.dumps(claims)}$f$,true);"
    q+="UPDATE v4_ops_private.members SET active=false,revision=revision+1 WHERE is_root AND active;"
    for k in pairs:
        q+=f"ALTER ROLE w04_official_{k}_backend NOLOGIN; REVOKE w04_official_{k}_caller FROM w04_official_{k}_backend GRANTED BY {installer};"
    q+=f"""DO $$BEGIN IF public.v4_ops_legacy_root_access(true) OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles b ON m.member=b.oid WHERE b.rolname LIKE 'w04_official_%_backend') OR (SELECT count(*) FROM v4_ops_private.audit WHERE action='w04_root_activated')<>1 THEN RAISE EXCEPTION 'FIXTURE_INVERSE_FAILED';END IF;END$$;ROLLBACK;"""
    run(q);req(True,"activation: scoped inverse closes root/role paths and retains immutable audit")
    raise SystemExit(0)
run("""
do $$begin for i in 1..3 loop
 if i=1 and not exists(select 1 from pg_roles where rolname='anon') then create role anon;
 elsif i=2 and not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated;
 elsif i=3 and not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls;
 end if;end loop;end$$;
create schema auth;create schema v4_ops_private;
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create table v4_ops_private.members(wallet text primary key,actor uuid,revision bigint,is_root boolean,active boolean,expires_at timestamptz);
create table v4_ops_private.sessions(session_id uuid,actor uuid,wallet text,revision bigint);
create table v4_ops_private.fast_sessions(session_id uuid primary key,actor uuid,wallet text,revision bigint,wallet_only boolean,hard_expires_at timestamptz,last_active_at timestamptz);
create table v4_ops_private.wallet_login_policy(singleton boolean,enabled boolean,wallet_only boolean);
create table v4_ops_private.fast_session_policy(singleton boolean,enabled boolean);
create table v4_ops_private.wallet_step_policy(singleton boolean,mode text);
create function v4_ops_private.member_for_session() returns v4_ops_private.members language plpgsql as $$begin raise exception 'fast fixture denied' using errcode='42501';end$$;
create function v4_ops_private.member_for_basic_session() returns v4_ops_private.members language plpgsql as $$begin raise exception 'fast fixture denied' using errcode='42501';end$$;
create function public.v4_ops_legacy_wallet_admission(boolean) returns boolean language sql as $$select false$$;
create table public.products(id integer primary key,nft_item_address text,status text,type text);
create table public.paid_order(id integer primary key,snapshot jsonb);
insert into public.paid_order values(1,'{"paid":true}');
"""+exact("v4-admin-center-wallet-only.sql","v4_ops_private.auth_session")+exact("v4-admin-center-formal-mfa.sql","v4_ops_private.formal_session")+root_fn)
run(f"insert into auth.sessions values('{sid}','{actor}',null);insert into v4_ops_private.members values('synthetic','{actor}',1,true,true,clock_timestamp()+interval '10 minutes')")
# Reuse this exact disposable fixture for the closed assembly; no cloud connection.
# The combined review artifact never commits. A separate focus-only fixture can
# simulate a future COMMIT and independently verify it without running old groups.
mode=sys.argv[1:]
if mode not in ([],["--closed-install-review"],["--dependency-closure-review"]):
    raise SystemExit("Unknown isolated fixture mode")
if mode!=["--closed-install-review"]:
    # Disposable synthetic managed-role analogue, not actual Supabase. Existing
    # public default table ACLs deliberately grant the three client roles.
    run("""create role w04_closure_fixture_installer nologin noinherit createrole bypassrls;
    grant create on database w04_draft_test to w04_closure_fixture_installer;
    grant usage,create on schema public to w04_closure_fixture_installer;
    grant usage on schema auth to w04_closure_fixture_installer;
    grant select,update,trigger on public.products to w04_closure_fixture_installer;
    alter default privileges for role w04_closure_fixture_installer in schema public
      grant select,insert,update,delete on tables to anon,authenticated,service_role;""")
    run("insert into public.products values(901,'0:"+format(901,"064x")+"','listed','gift')")
    install="SET ROLE w04_closure_fixture_installer;"
    combined=subprocess.check_output(["node",str(root/"scripts/prepare-w04-closed-install.mjs"),"--with-closed-dependencies"],text=True)
    assert combined.endswith("ROLLBACK;\n\n") and not re.search(r"^COMMIT;$",combined,re.M)
    dep_post=(ops/"w04-dependency-closure-postcheck.sql").read_text().strip()
    w04_post=(ops/"w04-closed-install-postcheck.sql").read_text().strip()
    assert dep_post in combined and w04_post in combined
    no_residue="""select to_regnamespace('w04_official_private') is null
    and to_regclass('public.telegram_nft_collection_allowlist') is null and to_regclass('public.v4_offchain_channels') is null
    and to_regclass('v4_channel_admin_private.asset_intake') is null and to_regclass('v4_channel_admin_private.asset_manual_publication') is null
    and not exists(select 1 from pg_roles where left(rolname,13)='w04_official_')
    and not exists(select 1 from pg_trigger where left(tgname,4)='w04_')"""
    original="""select snapshot->>'paid'='true' and (select count(*) from public.products)=1
    and exists(select 1 from public.products where id=901 and status='listed' and type='gift' and nft_item_address='0:'||lpad(to_hex(901),64,'0')) from public.paid_order"""
    namespace_absent="select to_regnamespace('v4_channel_admin_private') is null"
    run(install+combined)
    req(run(no_residue)=="t" and run(namespace_absent)=="t" and run(original)=="t","W04 four-dependency + unchanged W04 managed-role review rolls back every new object")
    run("create table public.telegram_nft_collection_allowlist(id integer primary key);insert into public.telegram_nft_collection_allowlist values(7)")
    run(install+combined,False,expected_error="W04_DEP_NOT_FRESH")
    req(run("select id from public.telegram_nft_collection_allowlist")=="7" and run(namespace_absent)=="t" and run(original)=="t","W04 partial dependency presence HOLD: preexisting table and rows preserved")
    run("drop table public.telegram_nft_collection_allowlist restrict") # disposable fixture only
    run(install+combined.replace(dep_post,"GRANT SELECT ON public.v4_offchain_channels TO authenticated;\n"+dep_post,1),False,expected_error="W04_DEP_POST_TABLE_ACL")
    req(run(no_residue)=="t" and run(namespace_absent)=="t" and run(original)=="t","W04 unexpected dependency grant late failure rolls back four tables and W04")
    run(install+combined.replace(dep_post,"ALTER TABLE public.v4_offchain_channels ADD COLUMN unexpected_fixture text;\n"+dep_post,1),False,expected_error="W04_DEP_POST_SHAPE")
    req(run(no_residue)=="t" and run(namespace_absent)=="t" and run(original)=="t","W04 late unexpected column fails exact shape and rolls back all four dependencies plus W04")
    run(install+"create schema v4_channel_admin_private;create table v4_channel_admin_private.fixture_sentinel(id int primary key);insert into v4_channel_admin_private.fixture_sentinel values(5);grant usage on schema v4_channel_admin_private to authenticated")
    ns_check="""select nspowner::regrole::text||':'||coalesce(nspacl::text,'') from pg_namespace where nspname='v4_channel_admin_private'"""
    snapshot=run(ns_check)
    run(install+combined)
    req(run(no_residue)=="t" and run(ns_check)==snapshot and run("select id from v4_channel_admin_private.fixture_sentinel")=="5","W04 preexisting private namespace ACL and unrelated row preserved")
    run(install+"grant create on schema v4_channel_admin_private to anon")
    run(install+combined,False,expected_error="W04_DEP_NAMESPACE_OWNER_OR_CREATE")
    run(install+"revoke create on schema v4_channel_admin_private from anon")
    req(run(no_residue)=="t" and run(ns_check)==snapshot,"W04 external namespace CREATE rejected without touching existing namespace")
    if mode==["--dependency-closure-review"]:
        # Local disposable fixture only: simulated future commit, followed by
        # an independent READ ONLY connection using the same limited owner.
        run(install+combined.rsplit("ROLLBACK;",1)[0]+"COMMIT;")
        run(install+"BEGIN READ ONLY;SET LOCAL search_path='pg_catalog';"+w04_post+dep_post+"COMMIT;",app="w04-dependency-independent-postcheck")
        req(run(ns_check)==snapshot and run("select id from v4_channel_admin_private.fixture_sentinel")=="5" and run(original)=="t","W04 independent read-only shape/ACL/empty-table postcheck after simulated managed-role commit")
        for role in ("anon","authenticated","service_role","w04_official_draft_caller","w04_official_proof_caller","w04_official_review_caller"):
            for tab in ("public.telegram_nft_collection_allowlist","public.v4_offchain_channels","v4_channel_admin_private.asset_intake","v4_channel_admin_private.asset_manual_publication"):
                run("SET ROLE "+role+";SELECT * FROM "+tab,False,expected_error="permission denied")
        synthetic={"assetKey":"ton:nft:0:"+format(701,"064x"),"kind":"username","publicHandle":None,
            "ownerSubject":"0:"+format(702,"064x"),"collectionAddress":"0:"+format(703,"064x"),"identifier":"candidate_username",
            "ownerReviewRef":"owner_review_synthetic","saleReviewRef":"sale_review_synthetic","expiresAt":"2099-01-01T00:00:00Z"}
        run("SET ROLE w04_official_review_caller;SELECT w04_official_private.approve_admission('"+json.dumps(synthetic)+"'::jsonb)",False,expected_error="W04_REVIEW_HOLD")
        req(run("select count(*)=0 from w04_official_private.approved_sale_right")=="t","W04 roles cannot read closed tables; empty allowlist rejects NFT sale right without partial row")
        run(install+combined,False,expected_error="W04_DEP_NOT_FRESH")
        req(run(original)=="t","W04 combined reinstall rejected")
        raise SystemExit(0)
    run("drop table v4_channel_admin_private.fixture_sentinel restrict;drop schema v4_channel_admin_private restrict;delete from public.products where id=901") # disposable fixture only
# Retain the already accepted original synthetic dependencies and original CI cases.
run("""create schema v4_channel_admin_private;
create table public.v4_offchain_channels(chat_id text primary key,username text,state text);
create table v4_channel_admin_private.asset_intake(id uuid primary key,username text,withdrawn_at timestamptz);
create table v4_channel_admin_private.asset_manual_publication(intake_id uuid references v4_channel_admin_private.asset_intake(id),version integer,primary key(intake_id,version));
""")
run("create table public.telegram_nft_collection_allowlist(asset_type text,network text,collection_address text,enabled boolean,verified_at timestamptz)")
review=subprocess.check_output(["node",str(root/"scripts/prepare-w04-closed-install.mjs")],text=True)
assert review.endswith("ROLLBACK;\n\n") and not re.search(r"^COMMIT;$",review,re.M)
absent="""select to_regnamespace('w04_official_private') is null
 and not exists(select 1 from pg_roles where left(rolname,13)='w04_official_')
 and not exists(select 1 from pg_trigger where left(tgname,4)='w04_')"""
old_view="""select snapshot->>'paid'='true'
 and (select count(*) from public.products)=0 and (select count(*) from public.v4_offchain_channels)=0
 and (select count(*) from v4_channel_admin_private.asset_intake)=0
 and (select count(*) from v4_channel_admin_private.asset_manual_publication)=0 from public.paid_order"""
run(review)
req(run(absent)=="t" and run(old_view)=="t","W04 closed assembly single rollback: no roles/schema/triggers or legacy row change")
review_post=(ops/"w04-closed-install-postcheck.sql").read_text().strip()
assert review_post in review
run(review.replace(review_post,"GRANT EXECUTE ON FUNCTION w04_official_private.authorize() TO authenticated;\n"+review_post,1),False,expected_error="W04_POST_FUNCTION_ACL")
req(run(absent)=="t" and run(old_view)=="t","W04 late unexpected grant triggers whole transaction rollback")
if sys.argv[1:]==["--closed-install-review"]:
    # Disposable fixture ONLY. No executable commit pack is emitted or persisted.
    run(review.rsplit("ROLLBACK;",1)[0]+"COMMIT;")
    run("BEGIN READ ONLY;"+review_post+"COMMIT;",app="w04-independent-postcheck")
    req(run(old_view)=="t","W04 simulated commit and independent read-only postcheck, old rows intact")
    run("BEGIN;"+(ops/"w04-closed-install-precheck.sql").read_text()+"ROLLBACK;",False,expected_error="W04_PRE_NOT_FRESH")
    req(True,"W04 reinstall rejected with no change")
    raise SystemExit(0)
run((ops/"w04-official-draft-repository.sql").read_text())
prefix=lambda **kw: "SET ROLE w04_official_draft_caller;SET request.jwt.claims='"+json.dumps(dict({"sub":actor,"session_id":sid,"aal":"aal2","role":"authenticated","is_anonymous":False,"exp":int(time.time())+600},**kw))+"';"
key=lambda n: "ton:nft:0:"+format(n,"064x")
keys=[key(n) for n in range(1,7)]+["telegram:chat:-100001","telegram:chat:-100002","telegram:user:100003"]
kinds=["username","phone_number","gift","username","gift","gift","channel","group","bot"]
handles=[None]*6+["@channel1","@group001","@bot0001"]
def quote(x):return "'"+x.replace("'","''")+"'"
for k,kind,h in zip(keys,kinds,handles):
    run(f"insert into w04_official_private.evidence values({quote(k)},{quote(kind)},{quote(h) if h else 'null'},'verify','right',clock_timestamp()+interval '10 minutes',clock_timestamp()+interval '10 minutes',null,'available')")
def item(i,prev=0,override=None):
    identity={"kind":kinds[i],"key":keys[i]}
    if handles[i]:identity["publicHandle"]=handles[i]
    d=dict(source="official",state="draft",identity=identity,verificationRef="verify",saleRightRef="right")
    if override:d.update(override)
    return dict(draft=d,expectedVersion=prev,version=prev+1)
def write(items,create=True):
    return "select w04_official_private.write_batch("+quote(json.dumps(items))+"::jsonb,"+str(create).lower()+")"
def count():return int(run("select count(*) from w04_official_private.drafts"))
req(run(prefix()+"select w04_official_private.authorize()")=="t","exact P3 sensitive native AAL2 authorization")
for role in ("anon","authenticated","service_role"):
    run(f"set role {role};select w04_official_private.authorize()",False)
run(prefix()+"select * from w04_official_private.evidence",False)
run(prefix()+"insert into w04_official_private.drafts(asset_key) values('forged')",False)
req(True,"closed ACL: public roles denied, caller has no table DML or evidence read")
for kw in ({"aal":"aal1"},{"session_id":actor},{"sub":sid},{"exp":0},{"is_anonymous":True},{"role":"service_role"}):
    run(prefix(**kw)+"select w04_official_private.authorize()",False)
req(count()==0,"wrong claims/session rejected")
run(prefix()+write([item(0),item(1,override={"saleRightRef":"forged"})]),False)
req(count()==0,"second item fails after first write: whole batch rolled back")
run(prefix()+write([item(0),item(1),item(2),item(6),item(7),item(8)]))
req(count()==6,"all six categories persisted as drafts")
run(prefix()+write([item(0)]),False)
req(count()==6,"duplicate asset rejected by DB")
req(json.loads(run(prefix()+write([item(0,1),item(1,1)],False)))[0]["version"]==2,"existing batch CAS")
run(prefix()+write([item(0,2),item(1,1)],False),False)
req(run("select min(version) from w04_official_private.drafts where asset_key in ("+quote(keys[0])+","+quote(keys[1])+")")=="2","stale second CAS rolls back first")
run("update w04_official_private.evidence set sale_right_until=clock_timestamp()-interval '1 second' where asset_key="+quote(keys[2]))
run(prefix()+write([item(2,1)],False),False)
run("update w04_official_private.evidence set inventory_state='reserved' where asset_key="+quote(keys[3]))
run(prefix()+write([item(3)]),False)
req(count()==6,"expired sale rights and unavailable stock rejected")
run("insert into public.products values(1,"+quote(keys[4][8:])+",'listed','gift')")
run(prefix()+write([item(4)]),False)
run("insert into public.v4_offchain_channels values('-100001','othername','listed')")
run(prefix()+write([item(6,1)],False),False)
req(count()==6,"legacy NFT and stable Telegram inventory conflict rejected")
# Two real connections contend on same root mutation gate and draft key.
with ThreadPoolExecutor(max_workers=2) as ex:
    a=ex.submit(run,"BEGIN;"+prefix()+write([item(5)])+";SELECT pg_sleep(1.5);COMMIT",True,"w04-winner")
    for _ in range(60):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-winner' and wait_event='PgSleep')")=="t":break
        time.sleep(.03)
    else:raise AssertionError("winner not observed")
    b=ex.submit(run,prefix()+write([item(5)]),False,"w04-loser")
    for _ in range(35):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-loser' and cardinality(pg_blocking_pids(pid))>0)")=="t":break
        time.sleep(.03)
    else:raise AssertionError("no actual contention observed")
    a.result();b.result()
req(count()==7,"real concurrent duplicate blocked then rejected")
with ThreadPoolExecutor(max_workers=2) as ex:
    a=ex.submit(run,"BEGIN;"+prefix()+write([item(0,2)],False)+";SELECT pg_sleep(1.5);COMMIT",True,"w04-cas-winner")
    for _ in range(60):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-cas-winner' and wait_event='PgSleep')")=="t":break
        time.sleep(.03)
    else:raise AssertionError("CAS winner not observed")
    b=ex.submit(run,prefix()+write([item(0,2)],False),False,"w04-cas-loser")
    for _ in range(35):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-cas-loser' and cardinality(pg_blocking_pids(pid))>0)")=="t":break
        time.sleep(.03)
    else:raise AssertionError("no actual CAS contention observed")
    a.result();b.result()
req(run("select version from w04_official_private.drafts where asset_key="+quote(keys[0]))=="3","real concurrent CAS: one version advance only")
run("update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id="+quote(sid))
run(prefix()+write([item(5,1)],False),False)
req(run("select snapshot->>'paid' from public.paid_order")=="true" and run("select status from public.products where id=1")=="listed","native session expiry denied; ordinary seller and paid snapshot unchanged")

# W04 business metadata and admission: reuse the already synthetic fixture.
run(f"update auth.sessions set not_after=null where id='{sid}'")
run((ops/"w04-official-product-admission.sql").read_text())
newkeys=[key(n) for n in range(20,27)]+["telegram:chat:-200001","telegram:chat:-200002","telegram:user:200003"]
newkinds=["username","phone_number","gift","gift","gift","gift","gift","channel","group","bot"]
newhandles=[None]*7+["@channel2","@group002","@bot0002"]
for k,kind,h in zip(newkeys,newkinds,newhandles):
    run(f"insert into w04_official_private.evidence values({quote(k)},{quote(kind)},{quote(h) if h else 'null'},'verify2','right2',clock_timestamp()+interval '10 minutes',clock_timestamp()+interval '10 minutes',null,'available')")
def commercial(i,version=0,**overrides):
    meta={"name":"Synthetic item","description":"fixture only","mediaRef":None,"priceMode":"fixed_gram","priceUnits":"1000000001"}
    meta.update(overrides)
    return {"assetKey":newkeys[i],"expectedVersion":version,"metadata":meta}
def save(items):
    return "select w04_official_private.save_commercial_batch("+quote(json.dumps(items))+"::jsonb)"
def hold(items,on=True):
    return "select w04_official_private.change_listing_hold("+quote(json.dumps([{"assetKey":newkeys[i],"expectedVersion":v} for i,v in items]))+"::jsonb,"+str(on).lower()+")"
def version(i):return int(run("select version from w04_official_private.drafts where asset_key="+quote(newkeys[i])))
def held():return int(run("select count(*) from w04_official_private.listing_hold"))
for role in ("anon","authenticated","service_role"):
    run(f"set role {role};"+save([commercial(0)]),False)
    run(f"set role {role};"+hold([(0,1)]),False)
run(prefix()+"select * from w04_official_private.listing_hold",False)
run(prefix()+"select w04_official_private.touch_inventory('nft')",False)
run(prefix(aal="aal1")+save([commercial(0)]),False)
req(held()==0,"commercial/admission closed ACL and step-up")
# Late SQL constraint failure must undo previous draft and metadata rows.
run(prefix()+save([commercial(0),commercial(1,priceUnits="0")]),False)
req(run("select count(*) from w04_official_private.commercial")=="0" and run("select count(*) from w04_official_private.drafts where asset_key="+quote(newkeys[0]))=="0","commercial batch late failure entire rollback")
run(prefix()+save([commercial(0),commercial(1,priceMode="anchored_usdt",priceUnits="12345678"),commercial(2),commercial(7),commercial(8),commercial(9)]))
req(run("select count(*) from w04_official_private.commercial")=="6" and run("select price_units||':'||price_mode from w04_official_private.commercial where asset_key="+quote(newkeys[1]))=="12345678:anchored_usdt","six category metadata and exact anchor storage")
run(prefix()+save([commercial(0,1,name="Edited"),commercial(1,0)]),False)
req(version(0)==1 and run("select name from w04_official_private.commercial where asset_key="+quote(newkeys[0]))=="Synthetic item","mixed stale CAS metadata rollback")
run(prefix()+save([commercial(0,1,name="Edited"),commercial(3)]))
req(version(0)==2 and version(3)==1,"mixed new and existing commercial batch")
# If a guard is absent/disabled, admission does not assume seller protection.
run("alter table public.products disable trigger w04_protect_official_nft")
run(prefix()+hold([(0,2)]),False)
run("alter table public.products enable trigger w04_protect_official_nft")
req(held()==0,"disabled legacy guard fails closed")
# A late version conflict rolls back the first hold and inventory transition.
run(prefix()+hold([(0,2),(1,2)]),False)
req(held()==0 and version(0)==2 and run("select inventory_state from w04_official_private.evidence where asset_key="+quote(newkeys[0]))=="available","late hold CAS whole rollback")
run(prefix()+hold([(0,2),(1,1),(7,1),(8,1),(9,1)]))
req(held()==5 and version(0)==3 and version(7)==2,"atomic private listing holds across NFT and peer")
run(prefix()+save([commercial(0,3)]),False)
run(prefix()+hold([(0,3)]),False)
req(held()==5,"held draft cannot edit or re-reserve")
# Ordinary authenticated seller remains able to write unrelated inventory,
# but has no way to call private functions or bypass the trigger.
run("grant insert,update,select on public.products,public.v4_offchain_channels to authenticated")
run("set role authenticated;insert into public.products values(50,'0:"+format(999,"064x")+"','listed','gift')")
run("set role authenticated;insert into public.v4_offchain_channels values('-55555','unrelatedpeer','listed')")
run("set role authenticated;insert into public.products values(51,"+quote(newkeys[0][8:])+",'listed','username')",False)
# Same NFT in friendly/base64 form, and stable peer with changed handle.
import base64
friendly=base64.urlsafe_b64encode(bytes([17,0])+bytes.fromhex(newkeys[0].split(":")[-1])+bytes(2)).decode()
run("set role authenticated;insert into public.products values(52,"+quote(friendly)+",'listed','gift')",False)
run("set role authenticated;update public.products set nft_item_address="+quote(newkeys[1][8:])+" where id=50",False)
run("set role authenticated;insert into public.v4_offchain_channels values('-200001','renamed','listed')",False)
run("set role authenticated;insert into public.v4_offchain_channels values('-55556','bot0002','listed')",False)
run("set role authenticated;insert into public.products values(53,null,'listed','gift')",False)
run("insert into v4_channel_admin_private.asset_intake values('33333333-3333-4333-8333-333333333333','bot0002',null)",False)
run("insert into v4_channel_admin_private.asset_intake values('44444444-4444-4444-8444-444444444444','legacyentry',null)")
run("insert into v4_channel_admin_private.asset_manual_publication values('44444444-4444-4444-8444-444444444444',1)",False)
req(run("select nft_item_address from public.products where id=50")=="0:"+format(999,"064x") and held()==5,"future seller writes blocked on canonical/handle/unresolved conflicts; unrelated seller unchanged")
# Seller already holding a legacy RowExclusive lock causes official NOWAIT
# refusal, not an unbounded wait or partial official reservation.
with ThreadPoolExecutor(max_workers=2) as ex:
    seller=ex.submit(run,"BEGIN;INSERT INTO public.products VALUES(54,"+quote(newkeys[3][8:])+",'listed','gift');SELECT pg_sleep(1.5);COMMIT",True,"w04-legacy-first")
    for _ in range(60):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-legacy-first' and wait_event='PgSleep')")=="t":break
        time.sleep(.025)
    else:raise AssertionError("seller holder not observed")
    run(prefix()+hold([(3,1)]),False,expected_error="could not obtain lock on relation");seller.result()
req(version(3)==1 and held()==5,"legacy writer first: official NOWAIT rejects")
# Stale REPEATABLE READ seller read before official commit must not bypass guard.
run(prefix()+save([commercial(4)]))
with ThreadPoolExecutor(max_workers=2) as ex:
    stale=ex.submit(run,"BEGIN ISOLATION LEVEL REPEATABLE READ;SELECT count(*) FROM public.paid_order;SELECT pg_sleep(1.5);INSERT INTO public.products VALUES(55,"+quote(newkeys[4][8:])+",'listed','gift');COMMIT",False,"w04-stale-seller","could not serialize access due to concurrent update")
    for _ in range(60):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-stale-seller' and wait_event='PgSleep')")=="t":break
        time.sleep(.025)
    else:raise AssertionError("stale snapshot not observed")
    run(prefix()+hold([(4,1)]));stale.result()
req(held()==6 and run("select count(*) from public.products where id=55")=="0","stale repeatable-read seller denied after official reservation")
# Official winner blocks a real later seller mutation until its commit, then
# the seller fails against the committed hold (not a time-only race assertion).
run(prefix()+save([commercial(5)]))
with ThreadPoolExecutor(max_workers=2) as ex:
    owner=ex.submit(run,"BEGIN;"+prefix()+hold([(5,1)])+";SELECT pg_sleep(1.5);COMMIT",True,"w04-hold-first")
    for _ in range(60):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-hold-first' and wait_event='PgSleep')")=="t":break
        time.sleep(.025)
    else:raise AssertionError("hold winner not observed")
    seller=ex.submit(run,"INSERT INTO public.products VALUES(56,"+quote(newkeys[5][8:])+",'listed','gift')",False,"w04-held-seller","W04_OFFICIAL_INVENTORY_OCCUPIED")
    for _ in range(35):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-held-seller' and cardinality(pg_blocking_pids(pid))>0)")=="t":break
        time.sleep(.025)
    else:raise AssertionError("no actual legacy writer wait observed")
    owner.result();seller.result()
req(held()==7 and run("select count(*) from public.products where id=56")=="0","official reservation first: actual legacy writer wait then conflict")
# Cancel only an unpublished private hold using exact version.
run(prefix()+hold([(0,2)],False),False)
run(prefix()+hold([(0,3)],False))
req(version(0)==4 and run("select inventory_state from w04_official_private.evidence where asset_key="+quote(newkeys[0]))=="available","cancel exact version releases private stock")
run("set role authenticated;insert into public.products values(57,"+quote(newkeys[0][8:])+",'listed','username')")
run(prefix()+hold([(0,4)]),False)
run("update w04_official_private.evidence set revoked_at=clock_timestamp() where asset_key="+quote(newkeys[1]))
run(prefix()+hold([(1,2)],False))
req(run("select inventory_state from w04_official_private.evidence where asset_key="+quote(newkeys[1]))=="blocked" and run("select snapshot->>'paid' from public.paid_order")=="true","cancel revoked evidence leaves blocked; paid snapshot unchanged")
run("update w04_official_private.evidence set verified_until=clock_timestamp()-interval '1 second' where asset_key="+quote(newkeys[2]))
run(prefix()+hold([(2,1)]),False)
req(version(2)==1,"expired proof cannot reserve")
read="select w04_official_private.read_commercial_batch(array["+quote(newkeys[4])+","+quote(key(888))+","+quote(newkeys[0])+"]::text[])"
rows=json.loads(run(prefix()+read))
bykey={r["assetKey"]:r for r in rows}
req(bykey[newkeys[4]]["state"]=="held" and bykey[newkeys[0]]["version"]==4 and bykey[key(888)]["state"]=="missing"
 and isinstance(bykey[newkeys[4]]["metadata"]["priceUnits"],str)
 and all(set(r)=={"assetKey","version","state","metadata"} for r in rows),"exact-key read held/missing/current version with no proof refs")
run("set role authenticated;"+read,False)

# Publication integration uses the existing disposable fixture and exact P3
# authorization. This is synthetic legal/provider evidence, not actual assets.
run((ops/"w04-official-product-publication.sql").read_text())
pkeys=[key(301),key(302),key(303),"telegram:chat:-300001","telegram:chat:-300002","telegram:user:300003"]
pkinds=["username","phone_number","gift","channel","group","bot"]
pnames=[None,None,None,"@publication_channel","@publication_group","@publication_bot"]
wallet="0:"+format(500,"064x")
collections=["0:"+format(n,"064x") for n in (501,502,503)]
def pub(items):
    return "select w04_official_private.publish_batch("+quote(json.dumps([{"assetKey":pkeys[i],"expectedVersion":v} for i,v in items]))+"::jsonb)"
def scope(i):return "select w04_official_private.proof_scope("+quote(pkeys[i])+")"
proof_prefix="set role w04_official_proof_caller;"
def observation(i):
    return "select w04_official_private.record_ownership(jsonb_build_object('scope',w04_official_private.proof_scope("+quote(pkeys[i])+"),'source',"+quote("ton_chain_direct" if i<3 else "telegram_creator")+",'observedAt',clock_timestamp()))"
def pc(i,media=None,v=0):
    return {"assetKey":pkeys[i],"expectedVersion":v,"metadata":{"name":"Publication fixture","description":"Synthetic","mediaRef":media,"priceMode":"anchored_usdt","priceUnits":"12345678"}}
def ph(items,on=True):
    return "select w04_official_private.change_listing_hold("+quote(json.dumps([{"assetKey":pkeys[i],"expectedVersion":v} for i,v in items]))+"::jsonb,"+str(on).lower()+")"
def catalog_count():return int(run("select count(*) from w04_official_private.official_catalog"))
def pvc(i):return int(run("select version from w04_official_private.drafts where asset_key="+quote(pkeys[i])))
for i,k in enumerate(pkeys):
    col=quote(collections[i]) if i<3 else "null"
    ident=quote(["publication_username","88812345678"][i]) if i<2 else "null"
    if i<3:run("insert into public.telegram_nft_collection_allowlist values("+quote(pkinds[i])+",'-239',"+col+",true,clock_timestamp())")
    run("insert into w04_official_private.approved_sale_right values("+",".join([quote(k),"gen_random_uuid()","gen_random_uuid()",quote(pkinds[i]),quote(pnames[i]) if pnames[i] else "null",quote(wallet if i<3 else "300009"),col,ident,"'owner-reviewed'","'sale-reviewed'","clock_timestamp()+interval '10 minutes'","null"])+")")
for role in ("anon","authenticated","service_role","w04_official_draft_caller"):
    run("set role "+role+";"+scope(0),False)
    run("set role "+role+";"+observation(0),False)
run(proof_prefix+pub([(0,2)]),False)
run(proof_prefix+"select * from w04_official_private.approved_sale_right",False)
run(prefix()+"insert into w04_official_private.approved_media values("+quote(pkeys[2])+",'media','review',clock_timestamp(),null)",False)
run(prefix()+"select * from w04_official_private.official_catalog",False)
req(catalog_count()==0,"private and distinct proof/administrator roles; no direct evidence or catalog writes")
# Bot public metadata/token not treated as ownership.
run(proof_prefix+scope(5),False,expected_error="W04_PROOF_SCOPE_HOLD")
run(proof_prefix+observation(5),False)
# Stale scope, mismatched source, old/future observation and disabled allowlist.
s=json.loads(run(proof_prefix+scope(0)))
for change in ({"ownerSubject":"0:"+format(777,"064x")},{"grantId":"00000000-0000-0000-0000-000000000001"},{"identifier":"different_name"}):
    forged=dict(s,**change)
    run(proof_prefix+"select w04_official_private.record_ownership(jsonb_build_object('scope',"+quote(json.dumps(forged))+"::jsonb,'source','ton_chain_direct','observedAt',clock_timestamp()))",False)
for src,t in (("telegram_creator","clock_timestamp()"),("ton_chain_direct","clock_timestamp()-interval '3 minutes'"),("ton_chain_direct","clock_timestamp()+interval '1 minute'")):
    run(proof_prefix+"select w04_official_private.record_ownership(jsonb_build_object('scope',w04_official_private.proof_scope("+quote(pkeys[0])+"),'source',"+quote(src)+",'observedAt',"+t+"))",False)
run("update public.telegram_nft_collection_allowlist set enabled=false where collection_address="+quote(collections[0]))
run(proof_prefix+scope(0),False)
run("update public.telegram_nft_collection_allowlist set enabled=true where collection_address="+quote(collections[0]))
req(run("select count(*) from w04_official_private.ownership_observation where observed_at is not null")=="0","Bot, wrong scope/source/time and unapproved collection fail closed")
for i in range(5):req(run(proof_prefix+observation(i))=="t","trusted proof intake "+pkinds[i])
# Provider refresh does not change stock, grant identity or draft version.
run(prefix()+save([pc(i,"gift-review-media" if i==2 else None) for i in range(5)]))
run(prefix()+ph([(i,1) for i in range(5)]))
run(proof_prefix+observation(0))
req(pvc(0)==2 and run("select inventory_state from w04_official_private.evidence where asset_key="+quote(pkeys[0]))=="reserved","proof refresh preserves reserved inventory and CAS")
run(prefix()+pub([(0,2),(2,2)]),False)
req(catalog_count()==0 and pvc(0)==2,"missing gift media approval rolls back entire publication batch")
run("insert into w04_official_private.approved_media values("+quote(pkeys[2])+",'gift-review-media','approved-media',clock_timestamp()+interval '10 minutes',null)")
run(prefix()+pub([(0,2),(1,1)]),False)
req(catalog_count()==0 and pvc(0)==2,"stale second publication CAS rolls back first")
run("update public.telegram_nft_collection_allowlist set enabled=false where collection_address="+quote(collections[1]))
run(prefix()+pub([(0,2),(1,2)]),False)
req(catalog_count()==0,"collection revocation after observation blocks publication")
run("update public.telegram_nft_collection_allowlist set enabled=true where collection_address="+quote(collections[1]))
run(prefix(aal="aal1")+pub([(0,2)]),False)
rows=json.loads(run(prefix()+pub([(i,2) for i in range(5)])))
req(catalog_count()==5 and len({r["productId"] for r in rows})==5 and all(r["state"]=="listed" and r["version"]==3 for r in rows),"all five currently verifiable categories published atomically in closed catalog")
run(prefix()+pub([(0,2)]),False)
run(prefix()+ph([(0,3)],False),False,expected_error="W04_PUBLISHED_HOLD_LOCKED")
run(prefix()+save([pc(0,v=3)]),False)
run("set role authenticated;insert into public.products values(801,"+quote(pkeys[0][8:])+",'listed','username')",False)
req(catalog_count()==5 and pvc(0)==3 and run("select count(*) from public.products where id=801")=="0","published stock cannot be cancelled, edited, duplicated or taken by seller")
readpub="select w04_official_private.read_publication_batch(array["+quote(pkeys[0])+","+quote(pkeys[2])+","+quote(pkeys[5])+"]::text[])"
rows=json.loads(run(prefix()+readpub))
req(all(r["state"]=="missing" or (r["product"]["checkoutEnabled"] is False and r["product"]["currency"]=="GRAM" and r["product"]["priceUnits"]=="12345678") for r in rows)
 and all(set(r)=={"assetKey","version","productId","state","product"} for r in rows)
 and not any("ownerSubject" in str(r) or "grantId" in str(r) for r in rows),"closed sanitized read with checkout disabled and exact anchor")
readstate="select w04_official_private.read_commercial_batch(array["+quote(pkeys[0])+"]::text[])"
req(json.loads(run(prefix()+readstate))[0]["state"]=="listed","admin draft read distinguishes publication from hold")
run("update w04_official_private.approved_sale_right set revoked_at=clock_timestamp() where asset_key="+quote(pkeys[0]))
run(proof_prefix+observation(0),False)
run("update w04_official_private.approved_media set revoked_at=clock_timestamp() where asset_key="+quote(pkeys[2]))
rows=json.loads(run(prefix()+readpub))
req([r["state"] for r in rows].count("unavailable")==2 and catalog_count()==5 and run("select snapshot->>'paid' from public.paid_order")=="true","revocation suppresses availability without freeing custody or mutating paid orders")

# Opening a newer attempt immediately blocks old proof; failure or a late
# result from the older attempt cannot resurrect availability.
old=json.loads(run(proof_prefix+scope(1)))
new=json.loads(run(proof_prefix+scope(1)))
def finish(s):
    return "select w04_official_private.record_ownership(jsonb_build_object('scope',"+quote(json.dumps(s))+"::jsonb,'source','ton_chain_direct','observedAt',clock_timestamp()))"
run(proof_prefix+finish(old),False,expected_error="W04_PROOF_STALE")
req(run("select w04_official_private.publication_ready("+quote(pkeys[1])+")")=="f","unfinished/failed fresh proof and superseded attempt fail closed")
run(proof_prefix+finish(new))
run(proof_prefix+finish(new),False,expected_error="W04_PROOF_STALE")
req(run("select w04_official_private.publication_ready("+quote(pkeys[1])+")")=="t","latest proof attempt once only; exact refresh preserves listed version")

# Final admin contract: one upload, no independent media/draft/reserve actions.
run((ops/"w04-official-product-admin-integration.sql").read_text())
akeys=[key(701),key(702),key(703),"telegram:chat:-700001","telegram:chat:-700002","telegram:user:700003"]
akinds=["username","phone_number","gift","channel","group","bot"]
review_prefix="set role w04_official_review_caller;"
def approved(i,**overrides):
    obj={"assetKey":akeys[i],"kind":akinds[i],"publicHandle":None if i<3 else ["@candidate_channel","@candidate_group","@candidate_bot"][i-3],
    "ownerSubject":wallet if i<3 else "700009","collectionAddress":collections[i] if i<3 else None,
    "identifier":["candidate_username","88887654321",None,None,None,None][i],
    "ownerReviewRef":"owner_review_"+str(i),"saleReviewRef":"sale_review_"+str(i),
    "expiresAt":"2099-01-01T00:00:00Z"}
    obj.update(overrides);return "select w04_official_private.approve_admission("+quote(json.dumps(obj))+"::jsonb)"
def uploaditem(i,**overrides):
    item={"assetKey":akeys[i],"kind":akinds[i],"metadata":{"description":"Synthetic upload","priceMode":"anchored_usdt","priceUnits":"12345678"}}
    item.update(overrides);return item
def upload(items):return "select w04_official_private.upload_and_publish_batch("+quote(json.dumps(items))+"::jsonb)"
aliases=["candidate_username","88887654321","plushpepe-123","@candidate_channel","@candidate_group"]
def resolve(items):return "select w04_official_private.resolve_upload_identifiers("+quote(json.dumps(items))+"::jsonb)"
def locator(i):return {"kind":akinds[i],"identifier":aliases[i]}
def readreview(i):return "select w04_official_private.read_review_status("+quote(akeys[i])+")"
def newobs(i,extra=None):
    obj=extra if extra is not None else ({"giftSlug":"plushpepe-123","giftTitle":"Plush Pepe #123"} if i==2 else {})
    return "select w04_official_private.record_ownership(jsonb_build_object('scope',w04_official_private.proof_scope("+quote(akeys[i])+"),'source',"+quote("ton_chain_direct" if i<3 else "telegram_creator")+",'observedAt',clock_timestamp())||"+quote(json.dumps(obj))+"::jsonb)"
def counts():
    return run("select "+ "||':'||".join("(select count(*)::text from w04_official_private."+t+" where asset_key in ("+','.join(map(quote,akeys))+"))" for t in ('drafts','commercial','listing_hold','official_catalog')))
for role in ("anon","authenticated","service_role","w04_official_proof_caller","w04_official_review_caller"):
    run("set role "+role+";"+upload([uploaditem(0)]),False)
for role in ("anon","authenticated","service_role","w04_official_proof_caller","w04_official_draft_caller"):
    run("set role "+role+";"+approved(0),False)
    run("set role "+role+";"+readreview(0),False)
run(review_prefix+"select * from w04_official_private.approved_sale_right",False)
run(review_prefix+"select w04_official_private.proof_scope("+quote(akeys[0])+")",False)
run(prefix(aal="aal1")+upload([uploaditem(0)]),False)
for sig in ("snapshot(text[])","write_batch(jsonb,boolean)","save_commercial_batch(jsonb)","read_commercial_batch(text[])","change_listing_hold(jsonb,boolean)","publish_batch(jsonb)"):
    req(run("select has_function_privilege('w04_official_draft_caller','w04_official_private."+sig+"','EXECUTE')")=="f","closed intermediate "+sig)
req(run("select to_regclass('w04_official_private.media_submission') is null and to_regclass('w04_official_private.admission_request') is null")=="t","no manual media or request tables")
run(review_prefix+approved(5),False)
run(review_prefix+approved(0,saleReviewRef="owner_review_0"),False)
run(review_prefix+approved(0,expiresAt="infinity"),False)
run(review_prefix+approved(0,collectionAddress="0:"+format(999,"064x")),False)
req(counts()=="0:0:0:0","no unauthorized or invalid grant upload")
grants=[]
for i in range(5):
    row=json.loads(run(review_prefix+approved(i)));grants.append(row["grantId"])
run(review_prefix+approved(0),False)
req(len(set(grants))==5 and json.loads(run(review_prefix+readreview(0)))["scope"]["grantId"]==grants[0],"independent reviewed sale rights and exact private status")
for role in ("anon","authenticated","service_role","w04_official_proof_caller","w04_official_review_caller"):
    run("set role "+role+";"+resolve([locator(0)]),False)
run(prefix(aal="aal1")+resolve([locator(0)]),False)
for bad in ([{"kind":"bot","identifier":"@candidate_bot"}],[{"kind":"username","identifier":"%"}],[dict(locator(0),ownerSubject="forged")]):
    run(prefix()+resolve(bad),False)
res=json.loads(run(prefix()+resolve([locator(i) for i in range(5)])))
req(res==[dict(locator(i),assetKey=akeys[i] if i!=2 else None) for i in range(5)] and counts()=="0:0:0:0","exact root-only alias lookup, no gift inference before proof, no business writes")
# Upload-specific proof initiation is restricted and reuses the same
# observation pipeline, but may never invalidate previously listed stock.
scopeupload="select w04_official_private.proof_scope_for_upload("+quote(akeys[0])+")"
for role in ("anon","authenticated","service_role","w04_official_review_caller","w04_official_draft_caller"):
    run("set role "+role+";"+scopeupload,False)
sc=json.loads(run(proof_prefix+scopeupload))
req(sc["assetKey"]==akeys[0] and sc["grantId"]==grants[0],"upload-specific proof scope authorized only to verifier")
run(prefix()+upload([uploaditem(0)]),False)
run(proof_prefix+newobs(2,{}),False)
run(proof_prefix+newobs(2,{"giftSlug":"fake-123","giftTitle":"Plush Pepe #123"}),False)
run(proof_prefix+newobs(0,{"giftSlug":"fake-123","giftTitle":"Fake #123"}),False)
for i in range(5):run(proof_prefix+newobs(i))
res=json.loads(run(prefix()+resolve([locator(i) for i in range(5)])))
req(res==[dict(locator(i),assetKey=akeys[i]) for i in range(5)],"five aliases resolve to exact reviewed keys with sanitized gift observation")
# Two approved NFT keys claiming the same gift slug are not auto-selected.
another=key(799)
ambiguous="select w04_official_private.record_ownership(jsonb_build_object('scope',w04_official_private.proof_scope("+quote(another)+"),'source','ton_chain_direct','observedAt',clock_timestamp(),'giftSlug','plushpepe-123','giftTitle','Plush Pepe #123'))"
run("begin;"+review_prefix+approved(2,assetKey=another)+";reset role;"+proof_prefix+ambiguous+";reset role;"+prefix()+resolve([locator(2)]),False,expected_error="W04_IDENTIFIER_HOLD")
req(run("select count(*) from w04_official_private.approved_sale_right where asset_key="+quote(another))=="0","conflicting gift aliases fail closed; synthetic conflict rolled back")
run("update w04_official_private.approved_sale_right set expires_at=clock_timestamp()-interval '1 second' where asset_key="+quote(akeys[1]))
req(json.loads(run(prefix()+resolve([locator(1)])))[0]["assetKey"] is None,"expired review does not resolve")
run("update w04_official_private.approved_sale_right set expires_at='2099-01-01T00:00:00Z' where asset_key="+quote(akeys[1]))
for wrong in ([uploaditem(0,identifier="different_name"),uploaditem(1)], [uploaditem(0),uploaditem(2,identifier="different-123")],[uploaditem(3,identifier="@wrong_channel")]):
    run(prefix()+upload(wrong),False,expected_error="W04_IDENTIFIER_HOLD")
req(counts()=="0:0:0:0","alias mismatch under publication locks rolls back whole batch")
for invalid in ([uploaditem(0),uploaditem(5)],[uploaditem(0),uploaditem(0)],[uploaditem(0,actor=actor)],[uploaditem(0,metadata={"description":"","priceMode":"fixed_gram","priceUnits":"1","mediaRef":"x"})],[uploaditem(0,kind="gift")]):
    run(prefix()+upload(invalid),False)
# valid first save, then invalid price in a later sorted key: entire procedure rolls back.
bad=uploaditem(1);bad["metadata"]["priceUnits"]="0"
run(prefix()+upload([uploaditem(0),bad]),False)
req(counts()=="0:0:0:0","late invalid price leaves no draft, commercial, hold or catalogue row")
# Ordinary inventory conflict rejects the entire batch, then remove only fixture.
run("update w04_official_private.ownership_observation set observed_at=clock_timestamp()-interval '10 minutes' where asset_key="+quote(akeys[2]))
run(prefix()+upload([uploaditem(0),uploaditem(2)]),False)
req(counts()=="0:0:0:0","stale gift proof prevents whole batch publication")
run(proof_prefix+newobs(2))
published=json.loads(run(prefix()+upload([uploaditem(i,identifier=aliases[i]) for i in range(5)])))
req(len(published)==5 and all(r["state"]=="listed" and r["version"]==3 for r in published) and counts()=="5:5:5:5","single SQL upload atomically lists five independent kinds")
listing=json.loads(run(prefix()+"select w04_official_private.read_publication_batch(array["+','.join(map(quote,akeys))+"]::text[])"))
bykind={r["product"]["type"]:r["product"] for r in listing if r["product"]}
req(bykind["username"]["name"]=="@candidate_username" and bykind["phone_number"]["name"]=="+88887654321" and bykind["channel"]["name"]=="@candidate_channel" and bykind["group"]["name"]=="@candidate_group","trusted canonical identity labels")
req(bykind["gift"]["name"]=="Plush Pepe #123" and bykind["gift"]["productMetadata"]=={"telegram_url":"https://t.me/nft/plushpepe-123"} and all(v["productMetadata"]=={} for k,v in bykind.items() if k!="gift") and all(not v["checkoutEnabled"] for v in bykind.values()),"gift only official animation reference; other kinds text-only; checkout disabled")
req(next(r for r in listing if r["assetKey"]==akeys[5])["state"]=="missing","Bot HOLD independent of five valid kinds")
run(prefix()+upload([uploaditem(0)]),False)
req(counts()=="5:5:5:5","duplicate upload cannot replace listed asset")
before=run("select observed_at::text||':'||attempt_id::text from w04_official_private.ownership_observation where asset_key="+quote(akeys[0]))
run(proof_prefix+scopeupload,False)
req(run("select observed_at::text||':'||attempt_id::text from w04_official_private.ownership_observation where asset_key="+quote(akeys[0]))==before and run("select w04_official_private.publication_ready("+quote(akeys[0])+")")=="t","duplicate upload refresh cannot invalidate listed proof or inventory")
revoke="select w04_official_private.revoke_admission("+quote(akeys[0])+","+quote(grants[0])+",'revocation_review')"
run(prefix()+revoke,False);run(review_prefix+revoke);run(review_prefix+revoke,False);run(proof_prefix+newobs(0),False)
req(run("select inventory_state from w04_official_private.evidence where asset_key="+quote(akeys[0]))=="reserved" and run("select w04_official_private.publication_ready("+quote(akeys[0])+")")=="f" and run("select snapshot->>'paid' from public.paid_order")=="true","revocation preserves custody and paid snapshot")

# Exercise the exact single-transaction forward delta envelope before the\n# existing per-source fixtures install those same four SQL files.\nsubprocess.run([sys.executable,str(Path(__file__).with_name("postgres-forward-delta-review.test.py")),"--existing-w04-fixture"],check=True)\n\n# Forward revision checks on new, disjoint synthetic listings. No reset/replay
# of historical fixture data; this makes the new slice part of required DB CI.
subprocess.run([sys.executable,str(Path(__file__).with_name("postgres-published-revisions.test.py")),"--existing-w04-fixture"],check=True)

# New lifecycle increment; uses the already synthetic revision fixtures.
subprocess.run([sys.executable,str(Path(__file__).with_name("postgres-published-lifecycle.test.py")),"--existing-w04-fixture"],check=True)
