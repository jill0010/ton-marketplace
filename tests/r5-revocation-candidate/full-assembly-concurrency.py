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


# Run only AFTER all candidate and source-shaped OAuth SQL is assembled.
# Every actor, session, state and wallet observation is synthetic.
def scope():
    a,s=str(uuid.uuid4()),str(uuid.uuid4())
    pair=f"'{a}','{s}'"
    sql(f"insert into auth.sessions(id,user_id) values('{s}','{a}')")
    def new_oauth():
        st=uuid.uuid4().hex+"A"*11
        require(sql(f"select public.r5_oauth_start({pair},'{st}',repeat('B',43),repeat('C',43))"),"t","oauth start")
        require(sql(f"select count(*) from public.r5_oauth_claim({pair},'{st}')"),"1","oauth claim")
        return f"select public.r5_oauth_finish_profile({pair},'{st}','123','fixture',null,null,null)"
    require(sql(new_oauth()),"t","oauth initial finish")
    r=sql(f"select verified_at::text from public.r5_lookup_live_identity({pair})")
    if not r or "'" in r:
        raise AssertionError("missing fixture revision")
    binding=f"{pair},'123','{r}'"
    p="offchain-test-v1:"+uuid.uuid4().hex+uuid.uuid4().hex
    q="offchain-test-v1:"+uuid.uuid4().hex+uuid.uuid4().hex
    issue=lambda x:f"select public.r5_issue_test_wallet_attempt({binding},'{x}')"
    verify=lambda x:f"select public.v4_offchain_consume_test_wallet_challenge({binding},'{x}','0:"+("c"*64)+"',floor(extract(epoch from clock_timestamp()))::bigint)"
    valid=lambda x:f"select public.r5_test_wallet_attempt_valid({binding},'{x}')"
    logout=f"select public.r5_oauth_logout({binding})"
    return pair,binding,p,q,issue,verify,valid,logout,new_oauth

pair,b,p,q,issue,verify,valid,logout,new_oauth=scope()
race("assembled concurrent issue",issue(p),issue(q),"t","f")
require(sql(f"select public.r5_wallet_session_state({b})"),"pending","one pending")
require(sql(f"select count(*) from public.v4_offchain_test_wallet_challenges where payload in ('{p}','{q}')"),"1","one persisted")

pair,b,p,q,issue,verify,valid,logout,new_oauth=scope()
race("assembled issue rollback",issue(p),issue(q),"t","t",finish="rollback")
require(sql(f"select count(*) from public.v4_offchain_test_wallet_challenges where payload in ('{p}','{q}')"),"1","one committed")

pair,b,p,q,issue,verify,valid,logout,new_oauth=scope()
require(sql(issue(p)),"t","issue")
race("assembled verify before OAuth logout",verify(p),logout,"t","t")
require(sql(valid(p)),"f","closed proof")
require(sql(f"select count(*) from public.v4_offchain_test_wallet_proofs where payload='{p}'"),"1","proof retained")

pair,b,p,q,issue,verify,valid,logout,new_oauth=scope()
require(sql(issue(p)),"t","issue")
race("assembled OAuth logout before verify",logout,verify(p),"t","f")
require(sql(valid(p)),"f","closed proof")

pair,b,p,q,issue,verify,valid,logout,new_oauth=scope()
finish=new_oauth()
race("assembled logout before OAuth finish",logout,finish,"t","f")
require(sql(f"select count(*) from public.r5_lookup_live_identity({pair})"),"0","identity gone")

pair,b,p,q,issue,verify,valid,logout,new_oauth=scope()
require(sql(issue(p)),"t","issue")
finish=new_oauth()
race("assembled new OAuth revision before stale logout",finish,logout,"t","f")
require(sql(f"select count(*) from public.r5_lookup_live_identity({pair})"),"1","new identity retained")
require(sql(issue(q)),"f","old revision closed")
require(sql(valid(p)),"f","old attempt invalid")

pair,b,p,q,issue,verify,valid,logout,new_oauth=scope()
finish=new_oauth()
race("assembled duplicate OAuth finish",finish,finish,"t","f")
require(sql(f"select count(*) from public.r5_lookup_live_identity({pair})"),"1","single identity")
print("PASS all seven full-assembly concurrency cases",flush=True)

a,s=str(uuid.uuid4()),str(uuid.uuid4())
pair=f"'{a}','{s}'"
st=uuid.uuid4().hex+"D"*11
sql(f"insert into auth.sessions(id,user_id) values('{s}','{a}')")
require(sql(f"set role service_role; select public.r5_oauth_start({pair},'{st}',repeat('B',43),repeat('C',43))"),"t","claim expiry fixture")
race("assembled native expiry before OAuth claim",f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{s}' returning true",f"select count(*) from public.r5_oauth_claim({pair},'{st}')","t","0")
require(sql(f"select count(*) from public.v4_telegram_login_challenges where session_id='{s}' and claimed_at is null"),"1","expired claim untouched")

# Actual restricted native helper owner, not the privileged fixture owner.
a,s=str(uuid.uuid4()),str(uuid.uuid4())
sql(f"insert into auth.sessions(id,user_id) values('{s}','{a}')")
call=f"set role r5_native_owner; select v4_channel_admin_private.r5_auth_session_live('{a}','{s}')"
expire=f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{s}' returning true"
race("restricted native helper retains row lock",call,expire,"t","t")
sql(f"update auth.sessions set not_after=null where id='{s}'")
race("restricted native helper rechecks expiry after row lock",expire,call,"t","f")
sql(f"delete from auth.sessions where id='{s}'")
print("PASS two restricted native owner actual lock waits",flush=True)
