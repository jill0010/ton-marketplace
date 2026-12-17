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



P="r5_asset_order_review."
def setup(kind="channel",asset=None):
    a,s,o=[str(uuid.uuid4()) for _ in range(3)]
    nonce=uuid.uuid4().hex+uuid.uuid4().hex
    asset=asset or "-"+str(1000000000000+int(uuid.uuid4().hex[:9],16))
    sql(f"insert into auth.sessions(id,user_id) values('{s}','{a}');insert into {P}identities values('{s}','{a}','12345',1,true,clock_timestamp()+interval '10 minutes');insert into {P}orders(id,adapter,kind,asset_id,actor,session_id,revision,action,open,telegram_id,identity_revision) values('{o}','telegram','{kind}','{asset}','{a}','{s}',1,'review_listing',true,'12345',1);insert into {P}telegram_evidence(nonce,order_id,actor,session_id,telegram_id,identity_revision,order_revision,action,kind,asset_id,evidence_hash,issued_at,expires_at,observed_at) values('{nonce}','{o}','{a}','{s}','12345',1,1,'review_listing','{kind}','{asset}',repeat('b',64),clock_timestamp()-interval '1 second',clock_timestamp()+interval '90 seconds',clock_timestamp())")
    call=f"select {P}admit_telegram('{o}','{a}','{s}','12345',1,1,'review_listing','{kind}','{asset}','{nonce}',repeat('b',64))"
    count=lambda:sql(f"select count(*) from {P}telegram_receipts where order_id='{o}'")
    return s,o,asset,call,count
s,o,asset,call,count=setup()
race("native asset same evidence concurrent",call,call,"t","f")
require(count(),"1","one receipt")
s,o,asset,call,count=setup()
race("native asset identity revocation first",f"update {P}identities set active=false,revision=2 where session_id='{s}' returning true",call,"t","f")
require(count(),"0","revoked identity")
s,o,asset,call,count=setup()
race("native asset parent revision first",f"update {P}orders set revision=2 where id='{o}' returning true",call,"t","f")
require(count(),"0","stale parent")
s,o,asset,call,count=setup()
_,_,_,other,other_count=setup("group",asset)
race("native asset cross-category physical collision",call,other,"t","f")
require(count(),"1","one chat receipt")
require(other_count(),"0","no second category")
print("PASS native asset candidate: four observed PostgreSQL lock waits",flush=True)
