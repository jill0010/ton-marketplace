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



# Load exact selected function and table declarations from the checked-in
# operational SQL. The surrounding tables are a deliberately narrow fixture.
from pathlib import Path
import re
ROOT = Path(__file__).resolve().parents[2]
source = (ROOT / "supabase/operations/v4-admin-center-bot-identity.sql").read_text()
def extract(pattern):
    hits = re.findall(pattern, source, re.S)
    if len(hits) != 1:
        raise AssertionError("source extraction mismatch: " + pattern)
    return hits[0]
parts = [(ROOT / "tests/r5-revocation-candidate/admin-oidc.fixture.sql").read_text()]
for table in ("bot_expected_ids", "bot_root_identity_pin", "bot_oidc_challenges"):
    parts.append(extract(r"(CREATE TABLE v4_ops_private\." + table + r"\(.*?\n\);)"))
    parts.append("ALTER TABLE v4_ops_private." + table + " ENABLE ROW LEVEL SECURITY;")
for name in ("v4_ops_private.bot_oidc_live", "public.v4_ops_bot_oidc_start", "public.v4_ops_bot_oidc_claim", "public.v4_ops_bot_oidc_finish", "public.v4_ops_bot_authorize_send"):
    parts.append(extract(r"(CREATE FUNCTION " + re.escape(name) + r"\(.*?\$fn\$;)"))
# Use the actual ACL statements from the operational source, limited to these
# exact four signatures (other functions are not part of this fixture).
acl = extract(r"(REVOKE ALL ON FUNCTION public\.v4_ops_bot_expect_id\(.*?FROM PUBLIC,anon,authenticated,service_role;)")
grant = extract(r"(GRANT EXECUTE ON FUNCTION public\.v4_ops_bot_oidc_start\(.*?TO service_role;)")
for signature in ("v4_ops_private.bot_oidc_live(uuid,uuid,text,bigint)", "public.v4_ops_bot_oidc_start(uuid,uuid,text,bigint,text,text,text)", "public.v4_ops_bot_oidc_claim(uuid,uuid,text,bigint,text)", "public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text)", "public.v4_ops_bot_authorize_send(uuid,uuid)"):
    if signature not in acl or (signature.startswith("public.") and signature not in grant):
        raise AssertionError("source ACL missing " + signature)
    parts.append("REVOKE ALL ON FUNCTION " + signature + " FROM PUBLIC,anon,authenticated,service_role;")
    if signature.startswith("public."):
        parts.append("GRANT EXECUTE ON FUNCTION " + signature + " TO service_role;")
sql("\n".join(parts))
require(sql("select has_function_privilege('authenticated','public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text)','EXECUTE')"),"f","browser cannot finish")
require(sql("select has_function_privilege('anon','public.v4_ops_bot_oidc_claim(uuid,uuid,text,bigint,text)','EXECUTE')"),"f","anonymous cannot claim")
require(sql("select has_function_privilege('service_role','public.v4_ops_bot_oidc_finish(uuid,uuid,text,bigint,text,text,text)','EXECUTE')"),"t","trusted service finish")
def setup():
    actor, sid = str(uuid.uuid4()), str(uuid.uuid4())
    wallet = "0:" + uuid.uuid4().hex + uuid.uuid4().hex
    state = uuid.uuid4().hex + "A"*11
    tid = str(int(uuid.uuid4().hex[:14],16)+1)
    sql(f"insert into auth.sessions(id,user_id) values('{sid}','{actor}'); insert into v4_ops_private.members(wallet,actor,revision,is_root,active,expires_at) values('{wallet}','{actor}',1,false,true,clock_timestamp()+interval '1 day'); insert into v4_ops_private.sessions values('{sid}','{actor}','{wallet}',1,clock_timestamp()+interval '30 minutes'); insert into v4_ops_private.wallet_proofs values('{sid}','{actor}','{wallet}',clock_timestamp()); insert into v4_ops_private.bot_expected_ids(wallet,telegram_id,member_revision) values('{wallet}','{tid}',1)")
    args=f"'{actor}','{sid}','{wallet}',1,'{state}'"
    begin=f"select public.v4_ops_bot_oidc_start({args},repeat('B',43),repeat('C',43))"
    claim=f"select count(*) from public.v4_ops_bot_oidc_claim({args})"
    finish=f"select public.v4_ops_bot_oidc_finish({args},'{tid}',null)"
    check=lambda:sql(f"select count(*) from v4_ops_private.bot_bindings where wallet='{wallet}'")
    require(sql(begin),"t","challenge start")
    require(sql(claim),"1","challenge claim")
    return actor,sid,wallet,finish,check

actor,sid,wallet,finish,check=setup()
require(sql(finish),"t","valid exact binding")
require(sql(finish),"f","replay denied")
require(check(),"1","single binding")

actor,sid,wallet,finish,check=setup()
sql(f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{sid}'")
require(sql(finish),"f","native expiry denies finish")
require(check(),"0","expired no binding")

actor,sid,wallet,finish,check=setup()
# External Auth revocation does not take the application's advisory lock.
race("admin OIDC native revocation first",f"delete from auth.sessions where id='{sid}' returning true",finish,"t","f")
require(check(),"0","revoked no binding")

actor,sid,wallet,finish,check=setup()
race("admin OIDC native expiry update first",f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{sid}' returning true",finish,"t","f")
require(check(),"0","expiry no binding")

actor,sid,wallet,finish,check=setup()
race("admin OIDC membership revocation first",f"update v4_ops_private.members set active=false,revision=2 where wallet='{wallet}' returning true",finish,"t","f")
require(check(),"0","revoked member no binding")

actor,sid,wallet,finish,check=setup()
race("admin OIDC workspace removal first",f"delete from v4_ops_private.sessions where session_id='{sid}' returning true",finish,"t","f")
require(check(),"0","closed workspace no binding")

actor,sid,wallet,finish,check=setup()
race("admin OIDC finish first retains native lock",finish,f"delete from auth.sessions where id='{sid}' returning true","t","t")
require(check(),"1","binding committed before native revoke; not a session grant")
require(sql(finish),"f","post-revocation replay denied")
print("PASS admin OIDC exact-source SQL: 7 scenarios including 5 observed concurrent lock waits",flush=True)

# Eighth scenario: real root challenge lifecycle, independent numeric pin.
actor,sid,wallet,finish,check=setup()
sql(f"update v4_ops_private.members set is_root=true where wallet='{wallet}'")
require(sql(finish),"f","legacy expected ID is not independent root pin")
require(check(),"0","unpinned root no binding")
tid=sql(f"select telegram_id from v4_ops_private.bot_expected_ids where wallet='{wallet}'")
sql(f"delete from v4_ops_private.bot_oidc_challenges where session_id='{sid}'")
state=uuid.uuid4().hex+"R"*11
args=f"'{actor}','{sid}','{wallet}',1,'{state}'"
start=f"select public.v4_ops_bot_oidc_start({args},repeat('B',43),repeat('C',43))"
claim=f"select count(*) from public.v4_ops_bot_oidc_claim({args})"
finish=f"select public.v4_ops_bot_oidc_finish({args},'{tid}',null)"
require(sql(start),"f","root start without pin")
sql(f"insert into v4_ops_private.bot_root_identity_pin values('{wallet}','{tid}',2)")
require(sql(start),"f","pin revision mismatch")
sql(f"update v4_ops_private.bot_root_identity_pin set member_revision=1 where wallet='{wallet}'")
require(sql(start),"t","pinned root start")
require(sql(finish),"f","unclaimed root challenge")
require(sql(claim),"1","pinned root claim")
require(sql(f"select public.v4_ops_bot_oidc_finish({args},'99999999999999999999','svipi')"),"f","username cannot replace pinned ID")
require(sql(finish),"t","independently pinned root numeric ID; null username")
require(check(),"1","single pinned root binding")
require(sql(finish),"f","root replay denied")
for role in ("anon","authenticated","service_role"):
    require(sql(f"select has_table_privilege('{role}','v4_ops_private.bot_root_identity_pin','INSERT') or has_table_privilege('{role}','v4_ops_private.bot_root_identity_pin','UPDATE') or has_table_privilege('{role}','v4_ops_private.bot_root_identity_pin','DELETE')"),"f","root pin cannot be self provisioned")
print("PASS independent root pin; legacy expected ID alone denied, exact numeric identity accepted",flush=True)

# Actual final send authorization SQL, with synthetic queue and task only.
task,notice,lease=[str(uuid.uuid4()) for _ in range(3)]
sql(f"insert into v4_ops_private.tasks values('{task}',1,null,'open',true,0,null,'support'); insert into v4_ops_private.bot_notices select '{notice}','{lease}','uncertain',clock_timestamp(),binding_id,'{task}',1,'urgent' from v4_ops_private.bot_bindings where wallet='{wallet}'; insert into v4_ops_private.bot_policy values(true,true); insert into v4_ops_private.bot_health values('internal',true,clock_timestamp())")
send=f"select public.v4_ops_bot_authorize_send('{notice}','{lease}')"
require(sql("set role service_role; "+send),"t","pinned root notice")
sql(f"delete from v4_ops_private.bot_root_identity_pin where wallet='{wallet}'")
require(sql("set role service_role; "+send),"f","stale root notice without independent pin")
sql(f"insert into v4_ops_private.bot_root_identity_pin values('{wallet}','{tid}',2)")
require(sql(send),"f","notice pin revision mismatch")
sql(f"update v4_ops_private.bot_root_identity_pin set member_revision=1 where wallet='{wallet}'")
require(sql(send),"t","exact restored fixture pin")
require(sql(f"select public.v4_ops_bot_authorize_send('{notice}','{uuid.uuid4()}')"),"f","wrong send lease")
print("PASS exact-source final Bot notice authorization; pin removal/revision and lease denial; no send",flush=True)
