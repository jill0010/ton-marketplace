"""W04 forward delta: only the existing disposable PG17 fixture; never actual target.
The review body is reconstructed byte-for-byte from the four unchanged source files.
No signature, target input, migration ledger, production configuration or new runtime.
"""
import hashlib, json, os, re, subprocess, sys
from pathlib import Path

if sys.argv[1:] != ["--existing-w04-fixture"] or (os.getenv("PGHOST"),os.getenv("PGDATABASE"),os.getenv("PGUSER")) != ("127.0.0.1","w04_draft_test","postgres") or any(os.getenv(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-disposable W04 delta fixture")

ops=Path(__file__).resolve().parents[2]/"supabase/operations"
def digest(b): return hashlib.sha256(b).hexdigest()
SOURCES=[('w04-official-management-drafts.sql', '04078d446e58858d0ef62dbe6a1822026618a846fb9fe7f441fe9ebc0a366e4b'), ('w04-official-published-revisions.sql', '17144d056e7e41ada7cca21c5954c8b3ddfe3fd8eff738401e6f0022b084c466'), ('w04-official-published-lifecycle.sql', '6fc56989ee990930339709c9a60dcf5a1ba9881eb63ec8b7f885984fcff92395'), ('w04-official-published-proof-routing.sql', '7acea5673d71ab8287dc35794869946b1c40bfe4949254646071a702ffc8ccc3')]
PRE=b"-- W04 REVIEW ONLY; this file cannot be used on Staging.\n-- Original source bodies pinned; not a signed permit, never substitute COMMIT.\nBEGIN;\nSET LOCAL lock_timeout='5s';\nSET LOCAL statement_timeout='30s';\nDO $review_only$\nBEGIN\n IF current_database()<>'w04_draft_test' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet\n OR current_setting('server_version_num')::int/10000<>17 THEN\n  RAISE EXCEPTION 'W04_DISPOSABLE_REVIEW_ONLY';\n END IF;\nEND $review_only$;\n\nDO $review_pre$\nDECLARE ns oid; own oid;\nBEGIN\n SELECT oid,nspowner INTO STRICT ns,own FROM pg_namespace WHERE nspname='w04_official_private';\n IF own<>current_user::regrole OR EXISTS(\n WITH expected(role_name,fn) AS (VALUES\n  ('w04_official_draft_caller','authorize()'),\n  ('w04_official_draft_caller','read_publication_batch(text[])'),\n  ('w04_official_draft_caller','upload_and_publish_batch(jsonb)'),\n  ('w04_official_draft_caller','resolve_upload_identifiers(jsonb)'),\n  ('w04_official_proof_caller','proof_scope(text)'),\n  ('w04_official_proof_caller','record_ownership(jsonb)'),\n  ('w04_official_proof_caller','proof_scope_for_upload(text)'),\n  ('w04_official_review_caller','approve_admission(jsonb)'),\n  ('w04_official_review_caller','read_review_status(text)'),\n  ('w04_official_review_caller','revoke_admission(text,uuid,text)')),\n want AS (SELECT r.oid grantee,to_regprocedure('w04_official_private.'||x.fn)::oid f FROM expected x LEFT JOIN pg_roles r ON r.rolname=x.role_name),\n got AS (SELECT a.grantee,p.oid f FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a\n WHERE p.pronamespace=ns AND a.grantee<>own AND a.privilege_type='EXECUTE' AND NOT a.is_grantable AND a.grantor=own)\n SELECT 1 FROM ((SELECT * FROM want EXCEPT SELECT * FROM got) UNION ALL (SELECT * FROM got EXCEPT SELECT * FROM want)) d)\n OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a\n WHERE p.pronamespace=ns AND a.grantee<>own AND (a.is_grantable OR a.grantor<>own OR a.privilege_type<>'EXECUTE'))\n THEN RAISE EXCEPTION 'W04_REVIEW_PRE_ACL'; END IF;\nEND $review_pre$;\n"
POST=b"\nDO $review_post$\nDECLARE ns oid; own oid;\nBEGIN\n SELECT oid,nspowner INTO STRICT ns,own FROM pg_namespace WHERE nspname='w04_official_private';\n IF own<>current_user::regrole OR EXISTS(\n WITH expected(role_name,fn) AS (VALUES\n  ('w04_official_draft_caller','authorize()'),\n  ('w04_official_draft_caller','read_publication_batch(text[])'),\n  ('w04_official_draft_caller','upload_and_publish_batch(jsonb)'),\n  ('w04_official_draft_caller','resolve_upload_identifiers(jsonb)'),\n  ('w04_official_draft_caller','save_admin_drafts(jsonb)'),\n  ('w04_official_draft_caller','read_admin_drafts(text[])'),\n  ('w04_official_draft_caller','publish_admin_drafts(jsonb)'),\n  ('w04_official_draft_caller','list_admin_products(text,integer)'),\n  ('w04_official_draft_caller','change_published_listing(jsonb)'),\n  ('w04_official_proof_caller','proof_scope(text)'),\n  ('w04_official_proof_caller','record_ownership(jsonb)'),\n  ('w04_official_proof_caller','proof_scope_for_upload(text)'),\n  ('w04_official_proof_caller','published_proof_scope(text,bigint,boolean)'),\n  ('w04_official_proof_caller','record_published_ownership(jsonb)'),\n  ('w04_official_proof_caller','published_operation_proof_scope(text,bigint,text)'),\n  ('w04_official_review_caller','approve_admission(jsonb)'),\n  ('w04_official_review_caller','read_review_status(text)'),\n  ('w04_official_review_caller','revoke_admission(text,uuid,text)'),\n  ('w04_official_review_caller','approve_published_sale_right(jsonb)'),\n  ('w04_official_review_caller','revoke_published_sale_right(text,uuid,text)')),\n want AS (SELECT r.oid grantee,to_regprocedure('w04_official_private.'||x.fn)::oid f FROM expected x LEFT JOIN pg_roles r ON r.rolname=x.role_name),\n got AS (SELECT a.grantee,p.oid f FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a\n WHERE p.pronamespace=ns AND a.grantee<>own AND a.privilege_type='EXECUTE' AND NOT a.is_grantable AND a.grantor=own)\n SELECT 1 FROM ((SELECT * FROM want EXCEPT SELECT * FROM got) UNION ALL (SELECT * FROM got EXCEPT SELECT * FROM want)) d)\n OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a\n WHERE p.pronamespace=ns AND a.grantee<>own AND (a.is_grantable OR a.grantor<>own OR a.privilege_type<>'EXECUTE'))\n THEN RAISE EXCEPTION 'W04_REVIEW_POST_ACL'; END IF;\nEND $review_post$;\n\nDO $review_tables$\nDECLARE t record; n integer:=0; own oid;\nBEGIN\n SELECT nspowner INTO STRICT own FROM pg_namespace WHERE nspname='w04_official_private';\n FOR t IN SELECT c.* FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace\n  WHERE s.nspname='w04_official_private' AND c.relname IN ('listing_revision','published_sale_grant','published_grant_observation') LOOP\n  n:=n+1;\n  IF t.relowner<>own OR t.relkind<>'r' OR NOT t.relrowsecurity\n   OR EXISTS(SELECT 1 FROM aclexplode(coalesce(t.relacl,acldefault('r',t.relowner))) a WHERE a.grantee<>own)\n   OR EXISTS(SELECT 1 FROM pg_attribute x CROSS JOIN LATERAL aclexplode(x.attacl) a WHERE x.attrelid=t.oid AND a.grantee<>own)\n   OR EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=t.oid)\n  THEN RAISE EXCEPTION 'W04_REVIEW_TABLE_ACL'; END IF;\n END LOOP;\n IF n<>3 OR EXISTS(SELECT 1 FROM w04_official_private.listing_revision)\n OR EXISTS(SELECT 1 FROM w04_official_private.published_sale_grant)\n OR EXISTS(SELECT 1 FROM w04_official_private.published_grant_observation)\n THEN RAISE EXCEPTION 'W04_REVIEW_TABLE_SHAPE'; END IF;\nEND $review_tables$;\nROLLBACK;\n"
REVIEW_SHA256='95ed74b1ab8cb8a988ffa057c3c5d263be1b4ca0d1b1915bb04629fa81cf9ed7'

parts=[PRE]
for name, expected in SOURCES:
    data=(ops/name).read_bytes()
    assert digest(data)==expected, name
    outer=list(re.finditer(rb"^(BEGIN|COMMIT|ROLLBACK);[ \t]*(?:\r?\n|$)",data,re.M))
    assert len(outer)==2 and outer[0][1]==b"BEGIN" and outer[1][1]==b"COMMIT" and outer[1].end()==len(data)
    prefix=data[:outer[0].start()]
    assert all(not line.strip() or line.startswith(b"--") for line in prefix.splitlines())
    parts.extend([b"\n-- Exact source SHA256 "+expected.encode()+b" "+name.encode()+b"\n",prefix,data[outer[0].end():outer[1].start()]])
review=b"".join(parts+[POST])
assert digest(review)==REVIEW_SHA256
assert re.findall(rb"^(BEGIN|COMMIT|ROLLBACK);",review,re.M)==[b"BEGIN",b"ROLLBACK"]

# GitHub's existing PG17 service publishes host loopback through a Docker
# bridge. The exact SQL intentionally checks the *server-side* address, so
# do not weaken or patch it. If the host connection is bridged, enter only the
# already-running pinned CI service (no new container) and use its loopback.
psql_args=["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-f","-"]
command=psql_args
def run(sql, err=None):
    if isinstance(sql,bytes): sql=sql.decode()
    p=subprocess.run(command,input=sql,text=True,capture_output=True,timeout=45,env={**os.environ,"PGOPTIONS":"-c statement_timeout=30000 -c lock_timeout=5000"})
    if err:
        assert p.returncode!=0 and err in p.stderr, p.stderr[:700]
    else:
        assert p.returncode==0,p.stderr[:700]
    return p.stdout.strip()

stamp_sql="""SELECT json_build_array(system_identifier::text,current_database(),
 (SELECT oid::text FROM pg_database WHERE datname=current_database()),
 current_setting('server_version_num')) FROM pg_control_system();"""
loopback_sql="SELECT current_database()='w04_draft_test' AND inet_server_addr()='127.0.0.1'::inet AND current_setting('server_version_num')::int/10000=17;"
if run(loopback_sql)!="t":
    assert os.getenv("GITHUB_ACTIONS")=="true" and os.getenv("CI")=="true" and os.getenv("PGPORT")=="5432" and os.getenv("PGPASSWORD")=="synthetic-wallet-ci-only", "Refusing non-CI bridged database"
    host_stamp=run(stamp_sql)
    ids=subprocess.check_output(["docker","ps","-q","--filter","publish=5432"],text=True,timeout=10).splitlines()
    assert ids and all(re.fullmatch(r"[0-9a-f]{12,64}",i) for i in ids)
    inspected=json.loads(subprocess.check_output(["docker","inspect",*ids],text=True,timeout=10))
    pinned="postgres:17@sha256:a14efa697bb582f59212a4f2005ba9429e8d5d1211c0473420c5355b81413006"
    known=[c for c in inspected if c.get("Config",{}).get("Image")==pinned and c.get("State",{}).get("Running") is True
        and c.get("NetworkSettings",{}).get("Ports",{}).get("5432/tcp")==[{"HostIp":"127.0.0.1","HostPort":"5432"}]]
    assert len(known)==1,"Expected exactly one pinned disposable PG17 service"
    cid=known[0]["Id"]
    assert re.fullmatch(r"[0-9a-f]{64}",cid)
    command=["docker","exec","-i","-e","PGPASSWORD","-e","PGOPTIONS",cid,*psql_args,"-h","127.0.0.1","-p","5432","-U","postgres","-d","w04_draft_test"]
    assert run(stamp_sql)==host_stamp,"Service loopback does not reach the same disposable database"
    print("PASS W04 pinned existing CI service and internal loopback identity",flush=True)
assert run(loopback_sql)=="t","Refusing non-loopback review"
# The baseline exists because the original fixture completed the four W04 base
# sources. Capture metadata and rows (synthetic only) via a new read connection.
catalog="""SELECT jsonb_build_object(
 'schema',(SELECT to_jsonb(n) FROM pg_namespace n WHERE nspname='w04_official_private'),
 'relations',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w04_official_private'),
 'functions',(SELECT jsonb_agg(jsonb_build_array(to_jsonb(p),pg_get_functiondef(p.oid)) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='w04_official_private'),
 'indexes',(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid=i.indrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w04_official_private'),
 'constraints',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname='w04_official_private'),
 'attributes',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attrelid,a.attnum) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w04_official_private' AND a.attnum>0),
 'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w04_official_private'),
 'triggers',(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.oid) FROM pg_trigger t WHERE NOT t.tgisinternal),
 'roles',(SELECT jsonb_agg(to_jsonb(r) ORDER BY r.oid) FROM pg_roles r),
 'membership',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.roleid,m.member,m.grantor) FROM pg_auth_members m),
 'default_acl',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.oid) FROM pg_default_acl a),
 'event_triggers',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.oid) FROM pg_event_trigger e));"""
def snapshot():
    tables=run("""SELECT format('%I.%I',n.nspname,c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND (n.nspname='w04_official_private' OR (n.nspname='public' AND c.relname IN ('products','paid_order'))) ORDER BY 1;""").splitlines()
    return run(catalog),[(t,run("SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text),'[]'::jsonb) FROM "+t+" x;")) for t in tables]

before=snapshot()
run(review)
assert snapshot()==before,"exact review left catalog, ACL, rows or role residue"
print("PASS W04 forward delta exact review SHA256 / single-transaction rollback / original catalog and rows unchanged",flush=True)

shape="""SELECT json_build_array(
 (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w04_official_private' AND c.relkind='r'),
 (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w04_official_private' AND c.relkind='i'),
 (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='w04_official_private'),
 (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal),
 (SELECT count(*) FROM pg_roles),
 (SELECT count(*) FROM pg_auth_members));"""
n0=json.loads(run(shape))
assert review.endswith(b"ROLLBACK;\n")
# Instrumented copy only for this disposable test: observe shape before the
# existing rollback. The exact review above is tested separately, unchanged.
n1=json.loads(run(review[:-len(b"ROLLBACK;\n")]+shape.encode()+b"\nROLLBACK;\n"))
assert [a-b for a,b in zip(n1,n0)]==[3,8,15,0,0,0], (n0,n1)
assert snapshot()==before
print("PASS W04 forward delta adds exactly 3 tables / 8 indexes / 15 functions / no trigger, role or membership delta",flush=True)

# Deliberately inject unexpected grants inside the same transaction; neither
# test installs anything. ON_ERROR_STOP closes the failed connection, rolling
# the transaction back. Exact guard rejection is required (not any error).
grant=b"GRANT EXECUTE ON FUNCTION w04_official_private.authorize() TO anon;\n"
for marker, error in [(b"DO $review_pre$", "W04_REVIEW_PRE_ACL"), (b"DO $review_post$", "W04_REVIEW_POST_ACL")]:
    assert review.count(marker)==1
    run(review.replace(marker,grant+marker,1),error)
    assert snapshot()==before
    print("PASS W04 forward delta unexpected "+error+" rejected with entire catalog and business-row rollback",flush=True)

# Phase-one ACL rehearsal only, after the existing exact full-candidate postcheck.
# Reuse the exact disposable guard and rollback; never touch shared/old grants.
phase1_acl = b"""
REVOKE EXECUTE ON FUNCTION
 w04_official_private.read_publication_batch(text[]),
 w04_official_private.upload_and_publish_batch(jsonb),
 w04_official_private.resolve_upload_identifiers(jsonb),
 w04_official_private.save_admin_drafts(jsonb),
 w04_official_private.read_admin_drafts(text[]),
 w04_official_private.publish_admin_drafts(jsonb),
 w04_official_private.change_published_listing(jsonb)
 FROM w04_official_draft_caller;
DO $phase1_acl$
DECLARE ns oid; own oid;
BEGIN
 SELECT oid,nspowner INTO STRICT ns,own FROM pg_namespace WHERE nspname='w04_official_private';
 IF EXISTS(
 WITH expected(role_name,fn) AS (VALUES
 ('w04_official_draft_caller','authorize()'),
 ('w04_official_draft_caller','list_admin_products(text,integer)'),
 ('w04_official_proof_caller','proof_scope(text)'),
 ('w04_official_proof_caller','record_ownership(jsonb)'),
 ('w04_official_proof_caller','proof_scope_for_upload(text)'),
 ('w04_official_proof_caller','published_proof_scope(text,bigint,boolean)'),
 ('w04_official_proof_caller','record_published_ownership(jsonb)'),
 ('w04_official_proof_caller','published_operation_proof_scope(text,bigint,text)'),
 ('w04_official_review_caller','approve_admission(jsonb)'),
 ('w04_official_review_caller','read_review_status(text)'),
 ('w04_official_review_caller','revoke_admission(text,uuid,text)'),
 ('w04_official_review_caller','approve_published_sale_right(jsonb)'),
 ('w04_official_review_caller','revoke_published_sale_right(text,uuid,text)')),
 want AS (SELECT r.oid grantee,to_regprocedure('w04_official_private.'||x.fn)::oid f FROM expected x LEFT JOIN pg_roles r ON r.rolname=x.role_name),
 got AS (SELECT a.grantee,p.oid f FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.pronamespace=ns AND a.grantee<>own AND a.privilege_type='EXECUTE' AND NOT a.is_grantable AND a.grantor=own)
 SELECT 1 FROM ((SELECT * FROM want EXCEPT SELECT * FROM got) UNION ALL (SELECT * FROM got EXCEPT SELECT * FROM want)) d)
 OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.pronamespace=ns AND a.grantee<>own AND (a.is_grantable OR a.grantor<>own OR a.privilege_type<>'EXECUTE'))
 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace=ns AND has_function_privilege('w04_official_draft_caller',p.oid,'EXECUTE'))<>2
 THEN RAISE EXCEPTION 'W04_PHASE1_ACL_HOLD'; END IF;
END $phase1_acl$;
"""
run(review[:-len(b"ROLLBACK;\n")]+phase1_acl+b"\nROLLBACK;\n")
assert snapshot()==before,"phase-one ACL review left catalog, privilege or row residue"
print("PASS W04 phase-one two EXECUTE permissions, other caller preimage preserved, full disposable rollback",flush=True)
