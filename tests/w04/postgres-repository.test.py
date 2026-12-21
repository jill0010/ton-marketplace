"""Only a disposable local PostgreSQL database, using existing psql harness style.
Synthetic native AAL2 root branch with exact P3 source, not actual Auth/API proof.
"""
import os, re, json, subprocess, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

if (os.getenv("PGHOST"), os.getenv("PGDATABASE"), os.getenv("PGUSER")) != ("127.0.0.1", "w04_draft_test", "postgres") or any(os.getenv(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-W04 isolated fixture")
root=Path(__file__).resolve().parents[2]
ops=root/"supabase/operations"
def run(q, ok=True, app="w04-test"):
    p=subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-c",q],env={**os.environ,"PGAPPNAME":app,"PGOPTIONS":"-c statement_timeout=10000 -c lock_timeout=5000"},capture_output=True,text=True,timeout=15)
    if (p.returncode==0)!=ok: raise AssertionError(p.stderr[:800] or "unexpected result "+p.stdout[:300])
    return p.stdout.strip()
def req(v,label):
    if not v: raise AssertionError(label)
    print("PASS",label,flush=True)
def exact(file,name):
    hits=re.findall(r"(CREATE (?:OR REPLACE )?FUNCTION "+re.escape(name)+r"\(.*?\$fn\$;)",(ops/file).read_text(),re.S|re.I)
    assert len(hits)==1
    return hits[0]
actor="11111111-1111-4111-8111-111111111111"; sid="22222222-2222-4222-8222-222222222222"
root_fn=exact("v4-admin-center-legacy-root-access.sql","public.v4_ops_legacy_root_access")
root_fn=re.sub(r"(auth.uid\(\) IS DISTINCT FROM )'[0-9a-f-]{36}'::uuid",rf"\g<1>'{actor}'::uuid",root_fn)
run("""
do $$begin for i in 1..3 loop
 if i=1 and not exists(select 1 from pg_roles where rolname='anon') then create role anon;
 elsif i=2 and not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated;
 elsif i=3 and not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls;
 end if;end loop;end$$;
create schema auth;create schema v4_ops_private;create schema v4_channel_admin_private;
create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create table v4_ops_private.members(wallet text primary key,actor uuid,revision bigint,is_root boolean,active boolean,expires_at timestamptz);
create table v4_ops_private.sessions(session_id uuid,actor uuid,wallet text,revision bigint);
create table v4_ops_private.fast_sessions(session_id uuid primary key,actor uuid,wallet text,revision bigint,wallet_only boolean,hard_expires_at timestamptz,last_active_at timestamptz);
create table v4_ops_private.wallet_login_policy(singleton boolean,enabled boolean,wallet_only boolean);
create table v4_ops_private.fast_session_policy(singleton boolean,enabled boolean);
create table v4_ops_private.wallet_step_policy(singleton boolean,mode text);
create function v4_ops_private.member_for_session() returns v4_ops_private.members language plpgsql as $$begin raise exception 'fast fixture denied' using errcode='42501';end$$;
create function v4_ops_private.member_for_basic_session() returns v4_ops_private.members language plpgsql as $$begin raise exception 'fast fixture denied' using errcode='42501';end$$;
create function public.v4_ops_legacy_wallet_admission(boolean) returns boolean language sql as $$select false$$;
create table public.products(id integer primary key,nft_item_address text,status text,type text);
create table public.v4_offchain_channels(chat_id text primary key,username text,state text);
create table v4_channel_admin_private.asset_intake(id uuid primary key,username text,withdrawn_at timestamptz);
create table v4_channel_admin_private.asset_manual_publication(intake_id uuid references v4_channel_admin_private.asset_intake(id),version integer,primary key(intake_id,version));
create table public.paid_order(id integer primary key,snapshot jsonb);
insert into public.paid_order values(1,'{"paid":true}');
"""+exact("v4-admin-center-wallet-only.sql","v4_ops_private.auth_session")+exact("v4-admin-center-formal-mfa.sql","v4_ops_private.formal_session")+root_fn)
run(f"insert into auth.sessions values('{sid}','{actor}',null);insert into v4_ops_private.members values('synthetic','{actor}',1,true,true,clock_timestamp()+interval '10 minutes')")
run((ops/"w04-official-draft-repository.sql").read_text())
prefix=lambda **kw: "SET ROLE w04_official_draft_caller;SET request.jwt.claims='"+json.dumps(dict({"sub":actor,"session_id":sid,"aal":"aal2","role":"authenticated","is_anonymous":False,"exp":int(time.time())+600},**kw))+"';"
key=lambda n: "ton:nft:0:"+format(n,"064x")
keys=[key(n) for n in range(1,7)]+["telegram:chat:-100001","telegram:chat:-100002","telegram:user:100003"]
kinds=["username","phone_number","gift","username","gift","gift","channel","group","bot"]
handles=[None]*6+["@channel1","@group001","@bot0001"]
def quote(x):return "'"+x.replace("'","''")+"'"
for k,kind,h in zip(keys,kinds,handles):
    run(f"insert into w04_official_private.evidence values({quote(k)},{quote(kind)},{quote(h) if h else 'null'},'verify','right',clock_timestamp()+interval '10 minutes',clock_timestamp()+interval '10 minutes',null,'available')")
def item(i,prev=0,override=None):
    identity={"kind":kinds[i],"key":keys[i]}
    if handles[i]:identity["publicHandle"]=handles[i]
    d=dict(source="official",state="draft",identity=identity,verificationRef="verify",saleRightRef="right")
    if override:d.update(override)
    return dict(draft=d,expectedVersion=prev,version=prev+1)
def write(items,create=True):
    return "select w04_official_private.write_batch("+quote(json.dumps(items))+"::jsonb,"+str(create).lower()+")"
def count():return int(run("select count(*) from w04_official_private.drafts"))
req(run(prefix()+"select w04_official_private.authorize()")=="t","exact P3 sensitive native AAL2 authorization")
for role in ("anon","authenticated","service_role"):
    run(f"set role {role};select w04_official_private.authorize()",False)
run(prefix()+"select * from w04_official_private.evidence",False)
run(prefix()+"insert into w04_official_private.drafts(asset_key) values('forged')",False)
req(True,"closed ACL: public roles denied, caller has no table DML or evidence read")
for kw in ({"aal":"aal1"},{"session_id":actor},{"sub":sid},{"exp":0},{"is_anonymous":True},{"role":"service_role"}):
    run(prefix(**kw)+"select w04_official_private.authorize()",False)
req(count()==0,"wrong claims/session rejected")
run(prefix()+write([item(0),item(1,override={"saleRightRef":"forged"})]),False)
req(count()==0,"second item fails after first write: whole batch rolled back")
run(prefix()+write([item(0),item(1),item(2),item(6),item(7),item(8)]))
req(count()==6,"all six categories persisted as drafts")
run(prefix()+write([item(0)]),False)
req(count()==6,"duplicate asset rejected by DB")
req(json.loads(run(prefix()+write([item(0,1),item(1,1)],False)))[0]["version"]==2,"existing batch CAS")
run(prefix()+write([item(0,2),item(1,1)],False),False)
req(run("select min(version) from w04_official_private.drafts where asset_key in ("+quote(keys[0])+","+quote(keys[1])+")")=="2","stale second CAS rolls back first")
run("update w04_official_private.evidence set sale_right_until=clock_timestamp()-interval '1 second' where asset_key="+quote(keys[2]))
run(prefix()+write([item(2,1)],False),False)
run("update w04_official_private.evidence set inventory_state='reserved' where asset_key="+quote(keys[3]))
run(prefix()+write([item(3)]),False)
req(count()==6,"expired sale rights and unavailable stock rejected")
run("insert into public.products values(1,"+quote(keys[4][8:])+",'listed','gift')")
run(prefix()+write([item(4)]),False)
run("insert into public.v4_offchain_channels values('-100001','othername','listed')")
run(prefix()+write([item(6,1)],False),False)
req(count()==6,"legacy NFT and stable Telegram inventory conflict rejected")
# Two real connections contend on same root mutation gate and draft key.
with ThreadPoolExecutor(max_workers=2) as ex:
    a=ex.submit(run,"BEGIN;"+prefix()+write([item(5)])+";SELECT pg_sleep(1.5);COMMIT",True,"w04-winner")
    for _ in range(60):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-winner' and wait_event='PgSleep')")=="t":break
        time.sleep(.03)
    else:raise AssertionError("winner not observed")
    b=ex.submit(run,prefix()+write([item(5)]),False,"w04-loser")
    for _ in range(35):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-loser' and cardinality(pg_blocking_pids(pid))>0)")=="t":break
        time.sleep(.03)
    else:raise AssertionError("no actual contention observed")
    a.result();b.result()
req(count()==7,"real concurrent duplicate blocked then rejected")
with ThreadPoolExecutor(max_workers=2) as ex:
    a=ex.submit(run,"BEGIN;"+prefix()+write([item(0,2)],False)+";SELECT pg_sleep(1.5);COMMIT",True,"w04-cas-winner")
    for _ in range(60):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-cas-winner' and wait_event='PgSleep')")=="t":break
        time.sleep(.03)
    else:raise AssertionError("CAS winner not observed")
    b=ex.submit(run,prefix()+write([item(0,2)],False),False,"w04-cas-loser")
    for _ in range(35):
        if run("select exists(select 1 from pg_stat_activity where application_name='w04-cas-loser' and cardinality(pg_blocking_pids(pid))>0)")=="t":break
        time.sleep(.03)
    else:raise AssertionError("no actual CAS contention observed")
    a.result();b.result()
req(run("select version from w04_official_private.drafts where asset_key="+quote(keys[0]))=="3","real concurrent CAS: one version advance only")
run("update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id="+quote(sid))
run(prefix()+write([item(5,1)],False),False)
req(run("select snapshot->>'paid' from public.paid_order")=="true" and run("select status from public.products where id=1")=="listed","native session expiry denied; ordinary seller and paid snapshot unchanged")
