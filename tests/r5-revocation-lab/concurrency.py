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

def state(ident):
    return sql(f"select (verified_at is not null)::int||':'||(revoked_at is not null)::int from {PREFIX}attempt where id='{ident}'")

a=fixture()
race("revoke before verification",call("revoke_attempt",a),call("accept_verified",a),"t","f")
require(state(a),"0:1","cancelled before completion")
require(sql(call("is_valid",a)),"f","cancelled invalid")

a=fixture()
race("verification before revoke",call("accept_verified",a),call("revoke_attempt",a),"t","t")
require(state(a),"1:1","consumed and revoked markers preserved")
require(sql(call("is_valid",a)),"f","revoked invalid")
require(sql(call("accept_verified",a)),"f","revoked cannot reactivate")

a=fixture()
race("concurrent duplicate verification",call("accept_verified",a),call("accept_verified",a),"t","f")
require(state(a),"1:0","single consumption")
require(sql(call("is_valid",a)),"t","valid after one consumption")

a=fixture()
race("concurrent idempotent revoke",call("revoke_attempt",a),call("revoke_attempt",a),"t","t")
before=sql(f"select revoked_at::text from {PREFIX}attempt where id='{a}'")
require(sql(call("revoke_attempt",a)),"t","repeated revoke")
require(sql(f"select revoked_at::text from {PREFIX}attempt where id='{a}'"),before,"revocation timestamp unchanged")
require(state(a),"0:1","idempotent marker")

a=fixture()
race("rolled back verification",call("accept_verified",a),call("accept_verified",a),"t","t",finish="rollback")
require(state(a),"1:0","rollback releases pending consumption")

a=fixture()
race("rolled back revocation",call("revoke_attempt",a),call("accept_verified",a),"t","t",finish="rollback")
require(state(a),"1:0","uncommitted cancellation not permanent")
print("PASS all six concurrent scenarios and postconditions",flush=True)
