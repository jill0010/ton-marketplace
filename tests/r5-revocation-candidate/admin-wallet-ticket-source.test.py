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




# Actual SQL definitions, synthetic native claims/keys. No token exchange or signature request.
from pathlib import Path
import re,json
ROOT=Path(__file__).resolve().parents[2]/"supabase/operations"
L="v4-admin-center-wallet-login.sql";W="v4-admin-center-wallet-only.sql";F="v4-admin-center-fast-session.sql";S="v4-admin-center-wallet-step.sql";A="v4-admin-center-wallet-step-audit-fix.sql"
def extract(file,pattern):
    hits=re.findall(pattern,(ROOT/file).read_text(),re.S|re.I)
    if len(hits)!=1:raise AssertionError("exact source extraction "+file+" "+pattern)
    return hits[0]
def fn(file,name):
    return extract(file,r"(CREATE (?:OR REPLACE )?FUNCTION "+re.escape(name)+r"\(.*?\$fn\$;)")
def table(file,name):
    return extract(file,r"(CREATE TABLE "+re.escape(name)+r"\(.*?\);)")
P="v4_ops_private."
pub="public.v4_ops_"
sql("create function auth.jwt() returns jsonb language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb$$;create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;"+
"alter table "+P+"wallet_proofs add column wallet_version text;alter table "+P+"wallet_proofs alter column verified_at set default clock_timestamp();"+
table(F,P+"fast_session_policy")+table(F,P+"fast_sessions")+table(S,P+"wallet_step_policy")+table(S,P+"wallet_step_challenges")+table(S,P+"wallet_step_receipts")+
"insert into "+P+"fast_session_policy values(true,true);insert into "+P+"wallet_step_policy values(true,'wallet');"+
"".join(table(L,P+n) for n in ["wallet_login_policy","wallet_login_challenges","wallet_login_attempts","wallet_login_tickets"])+
"insert into "+P+"wallet_login_policy values(true,true);"+
fn("v4-admin-center-formal-mfa.sql",P+"formal_session")+fn(W,P+"auth_session")+fn("v4-admin-center.sql",P+"log")+
"".join(fn(L,n) for n in [P+"wallet_login_requester",pub+"wallet_login_challenge",pub+"wallet_login_context",pub+"wallet_login_consume",pub+"wallet_login_bind"])+
"revoke all on function "+pub+"wallet_login_consume(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;grant execute on function "+pub+"wallet_login_consume(uuid,uuid,text,text,text) to service_role;"+
"revoke all on function "+pub+"wallet_login_bind(uuid),"+pub+"wallet_login_challenge() from public,anon,authenticated,service_role;grant execute on function "+pub+"wallet_login_bind(uuid),"+pub+"wallet_login_challenge() to authenticated;"+
"alter table "+P+"fast_sessions add column wallet_only boolean not null default false;alter table "+P+"wallet_login_policy add column wallet_only boolean not null default false;")
def fixture_ticket(mode=False):
    a,s,ra,rs=[str(uuid.uuid4()) for _ in range(4)]
    w="0:"+uuid.uuid4().hex+uuid.uuid4().hex
    sql(f"insert into auth.sessions(id,user_id) values('{s}','{a}'),('{rs}','{ra}');insert into {P}members(wallet,actor,revision,is_root,active,expires_at) values('{w}','{a}',1,false,true,clock_timestamp()+interval '10 minutes')")
    requester="set role authenticated;set request.jwt.claims='"+json.dumps({"sub":ra,"session_id":rs,"aal":"aal1","is_anonymous":True})+"';"
    p=json.loads(sql(requester+"select "+pub+"wallet_login_challenge()"))["payload"]
    consume=f"set role service_role;select {pub}wallet_login_consume('{ra}','{rs}','{p}','{w}','V4R2')"
    target="set role authenticated;set request.jwt.claims='"+json.dumps({"sub":a,"session_id":s,"aal":"aal1" if mode else "aal2","is_anonymous":False})+"';"
    return a,s,ra,rs,w,consume,target
def issue(x):
    result=sql(x[5])
    if not result:raise AssertionError("ticket issuance denied")
    return json.loads(result)["ticket"]
def bind(x,t,mode=False):
    return x[6]+"select "+pub+("wallet_only_bind" if mode else "wallet_login_bind")+"('"+t+"')"
def proof(x):
    return sql(f"select count(*) from {P}wallet_proofs where session_id='{x[1]}'")
def expire(s):
    return f"update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='{s}' returning true"
# Base version: actual challenge, issue, bind and replay.
x=fixture_ticket();t=issue(x);require(sql(bind(x,t)),"t","base exact bind");require(sql(bind(x,t)),"f","base replay")
x=fixture_ticket();race("wallet ticket base requester expiry before issue",expire(x[3]),x[5]+" is not null","t","f");require(proof(x),"0","no proof")
x=fixture_ticket();t=issue(x);race("wallet ticket base requester expiry before bind",expire(x[3]),bind(x,t),"t","f");require(proof(x),"0","no proof")
# Install actual wallet-only overrides in dependency order.
sql("alter table "+P+"wallet_login_challenges add column wallet_only boolean not null default false;alter table "+P+"wallet_login_tickets add column wallet_only boolean not null default false;"+
"".join(fn(W,pub+n) for n in ["wallet_login_challenge","wallet_login_context","wallet_login_consume","wallet_login_bind","wallet_only_bind"])+
"revoke all on function "+pub+"wallet_only_bind(uuid) from public,anon,authenticated,service_role;grant execute on function "+pub+"wallet_only_bind(uuid) to authenticated;")
x=fixture_ticket();t=issue(x);require(sql(bind(x,t)),"t","override native bind")
x=fixture_ticket();t=issue(x);race("wallet ticket override member revision before bind",f"update {P}members set revision=2 where wallet='{x[4]}' returning true",bind(x,t),"t","f");require(proof(x),"0","no proof")
sql("update "+P+"wallet_login_policy set wallet_only=true")
x=fixture_ticket(True);t=issue(x);require(sql(bind(x,t,True)),"t","wallet-only exact bind");require(sql(bind(x,t,True)),"f","wallet-only replay")
x=fixture_ticket(True);t=issue(x);race("wallet-only requester expiry before bind",expire(x[3]),bind(x,t,True),"t","f");require(proof(x),"0","no proof")
x=fixture_ticket(True);t=issue(x);race("wallet-only target expiry before bind",expire(x[1]),bind(x,t,True),"t","f");require(proof(x),"0","no proof")
# Both actual wallet-step consume variants. Synthetic server verifier output.
for file in [S,A]:
    sql(fn(file,pub+"wallet_step_consume")+"revoke all on function "+pub+"wallet_step_consume(uuid,uuid,text,text) from public,anon,authenticated,service_role;grant execute on function "+pub+"wallet_step_consume(uuid,uuid,text,text) to service_role;")
    x=fixture_ticket(True);t=issue(x);require(sql(bind(x,t,True)),"t","step wallet bind")
    nonce=uuid.uuid4().hex+uuid.uuid4().hex
    sql(f"insert into {P}wallet_step_challenges values('{x[1]}','{x[0]}','{x[4]}',1,'{nonce}',clock_timestamp(),clock_timestamp()+interval '3 minutes','wallet')")
    consume=f"set role service_role;select {pub}wallet_step_consume('{x[0]}','{x[1]}','{nonce}','{x[4]}')"
    require(sql(consume),"t","step consume positive "+file);require(sql(consume),"f","step replay "+file)
    sql(f"delete from {P}wallet_step_receipts where session_id='{x[1]}';insert into {P}wallet_step_challenges values('{x[1]}','{x[0]}','{x[4]}',1,'{nonce}',clock_timestamp(),clock_timestamp()+interval '3 minutes','wallet')")
    race("wallet step native expiry before consume "+file,expire(x[1]),consume,"t","f")
    require(sql(f"select count(*) from {P}wallet_step_receipts where session_id='{x[1]}'"),"0","no receipt")
print("PASS wallet ticket base and override, both step consume versions, seven actual lock waits",flush=True)
# Separate script runs after root test; no later test depends on admin fixture contents.
