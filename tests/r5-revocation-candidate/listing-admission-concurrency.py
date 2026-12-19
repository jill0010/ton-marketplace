"""Disposable PostgreSQL CI only. No Supabase, external hosts, or real proof material."""
import os
import queue
import subprocess
import threading
import time
import uuid

if (os.environ.get("PGHOST"), os.environ.get("PGDATABASE"), os.environ.get("PGUSER")) != ("127.0.0.1", "r5_lab", "r5_lab"):
    raise SystemExit("Refusing non-lab database")
if any(os.environ.get(k) for k in ("PGSERVICE", "PGSERVICEFILE", "PGHOSTADDR")):
    raise SystemExit("Unexpected connection override")

CMD = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]
PREFIX = "r5_revocation_lab."
BINDING = "'fixture-actor','fixture-session-a','fixture-rev-a'"
def env(name):
    return {**os.environ, "PGAPPNAME": name, "PGOPTIONS": "-c statement_timeout=15000 -c lock_timeout=12000 -c idle_in_transaction_session_timeout=20000"}
def sql(query, name="r5-lab-observer"):
    return subprocess.check_output(CMD+["-c", query], env=env(name), text=True, timeout=20).strip()
def require(value, expected, label):
    if value != expected:
        raise AssertionError(f"{label}: expected {expected!r}, got {value!r}")
def fixture():
    ident = str(uuid.uuid4())
    sql(f"insert into {PREFIX}attempt(id,actor,session_id,identity_revision,issued_at,challenge_expires_at) values ('{ident}',{BINDING},clock_timestamp()-interval '1 second',clock_timestamp()+interval '120 seconds')")
    return ident
def call(fn, ident, binding=BINDING):
    return f"select {PREFIX}{fn}('{ident}',{binding})"
def race(label, first, second, first_expected, second_expected, finish="commit"):
    name_a, name_b = "r5-lab-holder", "r5-lab-waiter"
    a = subprocess.Popen(CMD, env=env(name_a), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
    b = None
    lines = queue.Queue()
    def pump():
        for line in a.stdout:
            lines.put(line.strip())
        lines.put(None)
    threading.Thread(target=pump, daemon=True).start()
    def send(cmd):
        a.stdin.write(cmd+"\n")
        a.stdin.flush()
    try:
        send("begin; "+first+";")
        require(lines.get(timeout=20), first_expected, label+" first result")
        b = subprocess.Popen(CMD+["-c", second], env=env(name_b), stdout=subprocess.PIPE, text=True)
        deadline = time.monotonic()+8
        while time.monotonic()<deadline:
            if b.poll() is not None:
                raise AssertionError(label+": contender finished before observed lock")
            blocked = sql("select exists(select 1 from pg_stat_activity w join pg_stat_activity h on h.application_name='r5-lab-holder' where w.application_name='r5-lab-waiter' and h.pid=any(pg_blocking_pids(w.pid)))")
            if blocked == "t":
                break
            time.sleep(.05)
        else:
            raise AssertionError(label+": actual lock wait not observed")
        send(finish+"; select 'released';")
        require(lines.get(timeout=20), "released", label+" holder release")
        output, _ = b.communicate(timeout=20)
        require(b.returncode, 0, label+" contender exit")
        require(output.strip(), second_expected, label+" second result")
        send("\\q")
        require(a.wait(timeout=5), 0, label+" holder exit")
        print("PASS", label, "(actual PostgreSQL blocking observed)", flush=True)
    finally:
        for p in (b,a):
            if p is not None and p.poll() is None:
                p.kill()
                p.wait(timeout=5)




from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sql((ROOT/"tests/r5-revocation-candidate/listing-admission.review.sql").read_text())
P="r5_listing_review."
sig=P+"admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)"
for role in ("anon","authenticated","service_role"):
    require(sql(f"select has_table_privilege('{role}','{P}proofs','INSERT')"),"f","proof injection")
    require(sql(f"select has_table_privilege('{role}','{P}observations','INSERT')"),"f","observation injection")
    require(sql(f"select has_table_privilege('{role}','{P}admissions','INSERT')"),"f","admission injection")
    require(sql(f"select has_function_privilege('{role}','{sig}','EXECUTE')"),"t" if role=="service_role" else "f","admission ACL")
def addr():return "0:"+uuid.uuid4().hex+uuid.uuid4().hex
def setup(kind="username",item=None):
    a,s,r,p,o=[str(uuid.uuid4()) for _ in range(5)]
    w,c=addr(),addr()
    i=item or addr()
    h="a"*64
    sql(f"insert into auth.sessions(id,user_id) values('{s}','{a}'); insert into {P}proofs(id,request_id,actor,session_id,network,wallet,kind,item,collection,item_index,terms_hash,verified_at,expires_at) values('{p}','{r}','{a}','{s}',-239,'{w}','{kind}','{i}','{c}',7,'{h}',clock_timestamp()-interval '1 second',clock_timestamp()+interval '90 seconds'); insert into {P}observations(id,proof_id,network,owner_wallet,kind,item,collection,item_index,observed_at,evidence_hash,collection_verified,ownership_verified) values('{o}','{p}',-239,'{w}','{kind}','{i}','{c}',7,clock_timestamp(),repeat('b',64),true,true)")
    return dict(request=r,actor=a,session=s,proof=p,observation=o,network=-239,wallet=w,kind=kind,item=i,collection=c,index=7,terms=h)
def call(d,**changes):
    x={**d,**changes}
    args=",".join(str(v) if isinstance(v,int) else "'"+v+"'" for v in x.values())
    return "select "+P+"admit("+args+")"
def count(d):
    return sql(f"select count(*) from {P}admissions where request_id='{d['request']}'")
for kind in ("username","phone_number","gift"):
    d=setup(kind)
    require(sql("set role service_role; "+call(d)),"t","valid "+kind)
    require(sql(call(d)),"f","replay "+kind)
    require(count(d),"1","single admission")
print("PASS all three NFT classes, exact service role and single consumption",flush=True)
d=setup()
for change in (dict(actor=str(uuid.uuid4())),dict(session=str(uuid.uuid4())),dict(wallet=addr()),dict(kind="gift"),dict(item=addr()),dict(collection=addr()),dict(index=8),dict(terms="c"*64),dict(network=-3),dict(request=str(uuid.uuid4())),dict(observation=str(uuid.uuid4())),dict(kind="channel")):
    require(sql(call(d,**change)),"f","cross scope denied "+str(list(change)))
require(count(d),"0","no cross-scope admissions")
require(sql(call(d)),"t","denials did not consume correct proof")
print("PASS actor/session/wallet/asset/collection/index/network/terms/request/observation substitution",flush=True)
for mode in ("expired native","expired proof","stale observation","false owner","false collection","other owner"):
    d=setup()
    p,o,s=d["proof"],d["observation"],d["session"]
    if mode=="expired native": update=f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{s}'"
    elif mode=="expired proof": update=f"update {P}proofs set verified_at=clock_timestamp()-interval '3 minutes',expires_at=clock_timestamp()-interval '2 minutes' where id='{p}'"
    elif mode=="stale observation": update=f"update {P}observations set observed_at=clock_timestamp()-interval '31 seconds' where id='{o}'"
    elif mode=="false owner": update=f"update {P}observations set ownership_verified=false where id='{o}'"
    elif mode=="false collection": update=f"update {P}observations set collection_verified=false where id='{o}'"
    else: update=f"update {P}observations set owner_wallet='{addr()}' where id='{o}'"
    sql(update);require(sql(call(d)),"f",mode);require(count(d),"0",mode+" no write")
print("PASS expiry and independent ownership/collection denials",flush=True)
d=setup()
race("listing duplicate proof",call(d),call(d),"t","f")
require(count(d),"1","one reservation")
d=setup();e=setup("gift",d["item"])
race("listing cross-kind same asset",call(d),call(e),"t","f")
require(count(d),"1","one asset");require(count(e),"0","no alternate-kind reservation")
d=setup()
race("listing native revocation first",f"delete from auth.sessions where id='{d['session']}' returning true",call(d),"t","f")
require(count(d),"0","revoked no admission")
d=setup()
race("listing observation invalidation first",f"update {P}observations set ownership_verified=false where id='{d['observation']}' returning true",call(d),"t","f")
require(count(d),"0","invalidated ownership no admission")
d=setup()
race("listing admission rollback",call(d),call(d),"t","t",finish="rollback")
require(count(d),"1","one committed reservation")
print("PASS listing candidate: five observed PostgreSQL lock waits; no wallet payload",flush=True)
