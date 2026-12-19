"""Execute the repository's entire admin SQL CI order in a separate disposable DB.

Not a production installer: synthetic prerequisites from the existing Contracts
workflow, real checked-in SQL files and their original SQL tests. No shell eval,
network API, provider call, credentials from production, or financial execution.
"""
import json
import os
from pathlib import Path
import re
import subprocess

ROOT=Path(__file__).resolve().parents[2]
HERE=Path(__file__).resolve().parent
if tuple(os.environ.get(k) for k in ("PGHOST","PGPORT","PGUSER","PGDATABASE","PGPASSWORD"))!=("127.0.0.1","5432","r5_lab","r5_lab","synthetic-ci-only") or any(os.environ.get(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-lab database")
if os.environ.get("GITHUB_ACTIONS")!="true":
    raise SystemExit("Only the disposable GitHub Actions fixture may run this assembly")
LAB="r5_workspace_lab"
BASE=["psql","-X","-h","127.0.0.1","-p","5432","-U","r5_lab","-v","ON_ERROR_STOP=1","-qAt"]
env={**os.environ,"PGAPPNAME":"r5-workspace-ordered-fixture","PGOPTIONS":"-c statement_timeout=60000 -c lock_timeout=10000 -c idle_in_transaction_session_timeout=60000"}
def psql(db, statement=None, file=None, timeout=90):
    args=BASE+["-d",db]
    if file is not None:args+=["-f",str(file)]
    result=subprocess.run(args,input=statement,text=True,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
    if result.returncode:
        print(result.stdout,flush=True)
        print(result.stderr,flush=True)
        raise AssertionError("PostgreSQL assembly or authorization failed: "+str(file or db))
    return result.stdout.strip()
def ensure(value,message):
    if not value:raise AssertionError(message)
manifest=json.loads((HERE/"workspace-ordered-assembly.json").read_text())
source=(ROOT/manifest["source"]).read_text()
a=source.index("      - name: "+manifest["sourceSection"])
b=source.index("      - name: Verify listing admission, historical versions and proven sales",a)
lines=iter(source[a:b].splitlines())
observed=[]
for line in lines:
    l=line.strip()
    m=re.fullmatch(r"sudo -u postgres psql -v ON_ERROR_STOP=1 -d v4_ops_ci -f (supabase/operations/[a-z0-9.-]+\.sql)",l)
    if m:
        observed.append({"file":m.group(1)})
    elif l=="sudo -u postgres psql -v ON_ERROR_STOP=1 -d v4_ops_ci <<'SQL'":
        buf=[]
        for line in lines:
            if line.strip()=="SQL":break
            ensure(line.startswith("          "),"fixture indentation changed")
            buf.append(line[10:])
        else:raise AssertionError("missing fixture terminator")
        observed.append({"fixture":"\n".join(buf)})
# The D freeze remains the original exact sequence. Candidate adds 15 V4
# Mini App modules/regressions at their verified Contracts CI position.
ensure([entry for entry in observed if entry in manifest["plan"]]==manifest["plan"],"Frozen D SQL plan removed or reordered")
ensure(observed==manifest["candidatePlan"],"Candidate Contracts SQL installation sequence or fixture changed; review explicitly")
names=sorted(set(re.findall(r'"(v4_ops_[a-z0-9_]+)"',(ROOT/"src/lib/admin-workspace-rpc.ts").read_text())))
expected=manifest["expectedSignatures"]
ensure(len(names)==64 and names==sorted(expected),"client/manifest drift")
ensure(sum("file" in x for x in observed)==100 and sum("fixture" in x for x in observed)==4,"source coverage changed")
ensure(psql("r5_lab","select current_database()||':'||current_user;")=="r5_lab:r5_lab","wrong lab")
ensure(psql("r5_lab","select count(*) from pg_database where datname='r5_workspace_lab';")=="0","refusing existing workspace database")
psql("r5_lab","create database r5_workspace_lab template template0;")
installed=0
regressions=0
snapshots={}
try:
    ensure(psql(LAB,"select current_database()||':'||current_user;")==LAB+":r5_lab","wrong isolated database")
    ensure(psql(LAB,"select count(*) from pg_roles where rolname in ('anon','authenticated','service_role');")=="3","missing lab roles")
    wanted=",".join("'"+n+"'" for n in names)
    query="""select coalesce(jsonb_agg(jsonb_build_object(
    'name',p.proname,'oid',p.oid,'signature',oidvectortypes(p.proargtypes),
    'owner',pg_get_userbyid(p.proowner),'definer',p.prosecdef,'config',p.proconfig,
    'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
    'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
    'service',has_function_privilege('service_role',p.oid,'EXECUTE'),
    'acl',p.proacl::text,'unexpectedGrant',exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x
       where x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='authenticated')) or (x.grantee<>p.proowner and x.is_grantable))),
    'definitionHash',md5(pg_get_functiondef(p.oid))) order by p.proname,p.oid),'[]'::jsonb)::text
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ("""+wanted+");"
    for entry in observed:
        if "fixture" in entry:
            sql=entry["fixture"]
            if installed==0:
                # Newer reviewed authorization functions use Auth's native
                # not_after. Preserve original synthetic fixture otherwise.
                old="CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL);"
                ensure(sql.count(old)==1,"unexpected native fixture")
                sql=sql.replace(old,"CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);")
            psql(LAB,sql)
            continue
        rel=entry["file"]
        path=ROOT/rel
        ensure(path.is_file() and path.resolve().parent==ROOT/"supabase/operations","unexpected SQL path")
        print("RUN actual SQL",rel,flush=True)
        out=psql(LAB,file=path)
        if rel.endswith(".test.sql"):
            regressions+=1
            continue
        installed+=1
        current=json.loads(psql(LAB,query))
        for r in current:
            key=r["name"]+"("+r["signature"]+")"
            marker=[r["definitionHash"],r["acl"],r["config"],r["owner"]]
            if key not in snapshots or snapshots[key][-1]["marker"]!=marker:
                snapshots.setdefault(key,[]).append({"file":rel,"marker":marker})
    ensure(installed==58 and regressions==42,"SQL installation/regression count")
    rows=json.loads(psql(LAB,query))
    ensure(len(rows)==64 and sorted(r["name"] for r in rows)==names,"missing, duplicate or unexpected RPC overload")
    signature=lambda n:psql(LAB,"select to_regprocedure('public."+n+"("+expected[n]+")')::oid;")
    for r in rows:
        name=r["name"]
        ensure(signature(name)==str(r["oid"]),"signature mismatch "+name)
        ensure(r["definer"] and "search_path=\"\"" in (r["config"] or []),"unsafe definer/search path "+name)
        ensure(r["authenticated"] and not r["anon"] and not r["service"] and not r["unexpectedGrant"],"effective ACL mismatch "+name)
        history=snapshots[name+"("+r["signature"]+")"]
        print("EFFECTIVE_RPC "+json.dumps({"name":name,"signature":r["signature"],"acl":r["acl"],"owner":r["owner"],"definitionHash":r["definitionHash"],"versions":[{"file":h["file"],"definitionHash":h["marker"][0],"acl":h["marker"][1]} for h in history]},sort_keys=True),flush=True)
    ensure(psql(LAB,"select not (has_schema_privilege('anon','v4_ops_private','USAGE') or has_schema_privilege('authenticated','v4_ops_private','USAGE') or has_schema_privilege('service_role','v4_ops_private','USAGE'));")=="t","private schema exposed")
    # Invoke every exact signature under both forbidden roles, with typed
    # arguments, in an isolated transaction. Only SQLSTATE 42501 counts.
    def denied_block(role, subset):
        checks=[]
        for name in subset:
            types=expected[name].split(",") if expected[name] else []
            args=",".join("null::"+t for t in types)
            call="select public."+name+"("+args+")"
            checks.append("begin perform 1 from ("+call+") q;raise exception 'unexpected RPC success: "+name+"';exception when insufficient_privilege then null;end;")
        claims='{"sub":"c0000000-0000-4000-8000-000000000001","session_id":"c0000000-0000-4000-8000-000000000002","aal":"aal2","is_anonymous":false}'
        return "begin;select set_config('request.jwt.claims','"+claims+"',true);set local role "+role+";do $deny$ begin\n"+"\n".join(checks)+"\nend $deny$;rollback;"
    for role in ("anon","service_role"):
        psql(LAB,denied_block(role,names))
        print("PASS actual "+role+" invocation denied for all 64 signatures",flush=True)
    # No-argument entries let us test a missing native session without an
    # invalid input being mistaken for authorization denial. Other functions
    # retain their original operational tests and per-signature ACL checks.
    noargs=[n for n in names if expected[n]==""]
    psql(LAB,denied_block("authenticated",noargs))
    print("PASS actual authenticated missing native session denied for "+str(len(noargs))+" no-argument RPCs",flush=True)
    print("PASS 64/64 actual ordered workspace RPC effective ACLs; 58 SQL install files, 42 SQL regression files (50/35 frozen D plus 8/7 V4), 4 source fixture blocks",flush=True)
finally:
    psql("r5_lab","drop database r5_workspace_lab;")
    ensure(psql("r5_lab","select count(*) from pg_database where datname='r5_workspace_lab';")=="0","workspace database cleanup failed")
    print("PASS isolated workspace database removed",flush=True)
