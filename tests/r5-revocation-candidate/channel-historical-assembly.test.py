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
LAB="r5_channel_history_lab"
BASE=["psql","-X","-h","127.0.0.1","-p","5432","-U","r5_lab","-v","ON_ERROR_STOP=1","-qAt"]
env={**os.environ,"PGAPPNAME":"r5-channel-history-fixture","PGOPTIONS":"-c statement_timeout=60000 -c lock_timeout=10000 -c idle_in_transaction_session_timeout=60000"}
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
# Historical SQL is intentionally installed in its original per-version order,
# before final unified root. The integrated lab exercises actual final root.
manifest=json.loads((HERE/"p2-p3-integrated-assembly.json").read_text())
s=(ROOT/manifest["frontend"]).read_text()
a=s.index("      - name: Verify channel administrator access and audit in disposable PostgreSQL")
b=s.index("# Second disposable DB models the deployed legacy schema",a)
section=s[a:b]
history=["supabase/operations/"+n+".sql" for n in re.search(r"for f in (.*?); do",section).group(1).split()]
ensure(history==manifest["history"],"historical channel order changed")
ensure(psql("r5_lab","select current_database()||':'||current_user;")=="r5_lab:r5_lab","wrong lab")
ensure(psql("r5_lab","select count(*) from pg_database where datname='r5_channel_history_lab';")=="0","existing historical lab")
psql("r5_lab","create database r5_channel_history_lab template template0;")
try:
    # Exact historical Auth stand-in, not substituted into final integrated root.
    fixture=re.search(r"<<'SQL'\n([\s\S]*?)\n\s*SQL",section).group(1)
    lines=[line.strip() for line in fixture.splitlines() if not line.strip().startswith("create role ")]
    psql(LAB,"\n".join(lines))
    for rel in history:
        path=ROOT/rel
        ensure(path.is_file() and path.resolve().parent==ROOT/"supabase/operations","invalid history path")
        print("RUN historical channel SQL",rel,flush=True)
        psql(LAB,file=path)
    ensure(psql(LAB,"select count(*) from public.v4_offchain_orders;")=="0","historical order fixture escaped rollback")
    print("PASS historical channel SQL "+str(len(history))+" steps including "+str(sum(x.endswith(".test.sql") for x in history))+" original per-version regressions",flush=True)
finally:
    psql("r5_lab","drop database r5_channel_history_lab;")
    ensure(psql("r5_lab","select count(*) from pg_database where datname='r5_channel_history_lab';")=="0","history cleanup")
