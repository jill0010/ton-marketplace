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



# Native AAL2 branch only. Auth claims and root member are synthetic lab rows;
# no real token, MFA factor, wallet proof or external identity provider.
from pathlib import Path
import re,json
ROOT=Path(__file__).resolve().parents[2]/"supabase/operations"
def exact(file,name):
    hits=re.findall(r"(CREATE (?:OR REPLACE )?FUNCTION "+re.escape(name)+r"\(.*?\$fn\$;)",(ROOT/file).read_text(),re.S|re.I)
    if len(hits)!=1:raise AssertionError("root source extraction "+name)
    return hits[0]
root=exact("v4-admin-center-legacy-root-access.sql","public.v4_ops_legacy_root_access")
actor=re.search(r"auth.uid\(\) IS DISTINCT FROM '([0-9a-f-]{36})'::uuid",root).group(1)
wallet="0:"+uuid.uuid4().hex+uuid.uuid4().hex
sid=str(uuid.uuid4())
# Use exact formal_session, auth_session and root-access source. Inactive fast
# path ports deliberately deny; this does not test wallet-only authorization.
sql("create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$;create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;create table v4_ops_private.fast_sessions(session_id uuid primary key,actor uuid,wallet text,revision bigint,wallet_only boolean,hard_expires_at timestamptz,last_active_at timestamptz);create table v4_ops_private.wallet_login_policy(singleton boolean,enabled boolean,wallet_only boolean);create table v4_ops_private.fast_session_policy(singleton boolean,enabled boolean);create table v4_ops_private.wallet_step_policy(singleton boolean,mode text);create function v4_ops_private.member_for_basic_session() returns v4_ops_private.members language plpgsql as $$begin raise exception 'fast fixture denied' using errcode='42501';end$$;create function public.v4_ops_legacy_wallet_admission(boolean) returns boolean language sql as $$select false$$;"+exact("v4-admin-center-wallet-only.sql","v4_ops_private.auth_session")+exact("v4-admin-center-formal-mfa.sql","v4_ops_private.formal_session")+root+"revoke all on function public.v4_ops_legacy_root_access(boolean) from public,anon,authenticated,service_role;grant execute on function public.v4_ops_legacy_root_access(boolean) to authenticated;")
sql(f"insert into v4_ops_private.members(wallet,actor,revision,is_root,active,expires_at) values('{wallet}','{actor}',1,true,true,clock_timestamp()+interval '10 minutes');insert into auth.sessions(id,user_id) values('{sid}','{actor}')")
def call(aal="aal2",s=sid):
    claims=json.dumps({"sub":actor,"session_id":s,"aal":aal,"is_anonymous":False})
    return "set role authenticated;set request.jwt.claims='"+claims+"';select public.v4_ops_legacy_root_access(true)"
require(sql(call()),"t","actual native AAL2 root")
require(sql(call("aal1")),"f","AAL1 denied")
require(sql(call(s=str(uuid.uuid4()))),"f","wrong session denied")
race("actual root native expiry before sensitive action",f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{sid}' returning true",call(),"t","f")
sql(f"update auth.sessions set not_after=null where id='{sid}'")
race("actual root sensitive action retains native session lock",call(),f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{sid}' returning true","t","t")
require(sql(call()),"f","expired root denied")
sql(f"delete from auth.sessions where id='{sid}';delete from v4_ops_private.members where wallet='{wallet}';drop function public.v4_ops_legacy_root_access(boolean),public.v4_ops_legacy_wallet_admission(boolean),v4_ops_private.formal_session(),v4_ops_private.auth_session(),v4_ops_private.member_for_basic_session(),auth.uid(),auth.jwt();drop table v4_ops_private.fast_sessions,v4_ops_private.wallet_login_policy,v4_ops_private.fast_session_policy,v4_ops_private.wallet_step_policy;")
print("PASS actual native AAL2 root access: two observed PostgreSQL lock waits, stale session and AAL1 denied",flush=True)
