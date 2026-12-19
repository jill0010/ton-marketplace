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


# Fixtures are unique per case. All writes and checks are on disposable localhost only.
def scope():
    a,s=str(uuid.uuid4()),str(uuid.uuid4())
    r="2026-01-01T00:00:00+00:00"
    bind=f"'{a}','{s}','synthetic','{r}'"
    sql(f"insert into v4_channel_admin_private.fixture_sessions values({bind}); insert into v4_channel_admin_private.r5_session_guard(actor,session_id,telegram_id,revision) values({bind});")
    payload="offchain-test-v1:"+uuid.uuid4().hex+uuid.uuid4().hex
    other="offchain-test-v1:"+uuid.uuid4().hex+uuid.uuid4().hex
    issue=lambda p:f"select public.r5_issue_test_wallet_attempt({bind},'{p}')"
    verify=lambda p:f"select public.v4_offchain_consume_test_wallet_challenge({bind},'{p}','0:"+("c"*64)+"',floor(extract(epoch from clock_timestamp()))::bigint)"
    revoke=lambda p:f"select public.r5_revoke_test_wallet_attempt({bind},'{p}')"
    valid=lambda p:f"select public.r5_test_wallet_attempt_valid({bind},'{p}')"
    logout=f"select public.r5_close_wallet_session({bind})"
    return payload,other,issue,verify,revoke,valid,logout

p,q,issue,verify,revoke,valid,logout=scope()
require(sql(issue(p)),"t","issue")
race("candidate revoke before verify",revoke(p),verify(p),"t","f")
require(sql(valid(p)),"f","revoked invalid")
p,q,issue,verify,revoke,valid,logout=scope()
require(sql(issue(p)),"t","issue")
race("candidate verify before revoke",verify(p),revoke(p),"t","t")
require(sql(valid(p)),"f","revoked invalid")
require(sql(f"select count(*) from public.v4_offchain_test_wallet_proofs where payload='{p}'"),"1","consumed marker")
p,q,issue,verify,revoke,valid,logout=scope()
require(sql(issue(p)),"t","issue")
race("candidate duplicate consumption",verify(p),verify(p),"t","f")
require(sql(valid(p)),"t","one verified")
p,q,issue,verify,revoke,valid,logout=scope()
require(sql(issue(p)),"t","issue")
race("candidate logout before verification",logout,verify(p),"t","f")
require(sql(issue(q)),"f","closed session cannot issue")
p,q,issue,verify,revoke,valid,logout=scope()
require(sql(issue(p)),"t","issue")
race("candidate verification before logout",verify(p),logout,"t","t")
require(sql(valid(p)),"f","logout invalidates proof")
p,q,issue,verify,revoke,valid,logout=scope()
race("candidate logout before issue",logout,issue(q),"t","f")
p,q,issue,verify,revoke,valid,logout=scope()
require(sql(issue(p)),"t","issue")
race("candidate revoke before logout",revoke(p),logout,"t","t")
require(sql(valid(p)),"f","revoked invalid")
p,q,issue,verify,revoke,valid,logout=scope()
require(sql(issue(p)),"t","issue")
race("candidate logout before revoke",logout,revoke(p),"t","f")
require(sql(valid(p)),"f","closed invalid")
print("PASS all eight staging-shaped concurrent scenarios",flush=True)
