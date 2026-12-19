"""Execute the repository's entire admin SQL CI order in a separate disposable DB.

Not a production installer: synthetic prerequisites from the existing Contracts
workflow, real checked-in SQL files and their original SQL tests. No shell eval,
network API, provider call, credentials from production, or financial execution.
"""
import hashlib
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
LAB="r5_channel_workspace_lab"
BASE=["psql","-X","-h","127.0.0.1","-p","5432","-U","r5_lab","-v","ON_ERROR_STOP=1","-qAt"]
env={**os.environ,"PGAPPNAME":"r5-channel-workspace-fixture","PGOPTIONS":"-c statement_timeout=60000 -c lock_timeout=10000 -c idle_in_transaction_session_timeout=60000"}
def psql(db, statement=None, file=None, timeout=90, original_p34_binding=None):
    args=BASE+["-d",db]
    if original_p34_binding is not None:
        ensure(db==LAB and file==HERE/"business-reader-scope.test.sql","original P3.4 binding used outside reader regression")
        ensure(re.fullmatch(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?::[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}){2}",original_p34_binding) is not None,"invalid original P3.4 binding")
        args+=["-v","r5_original_p34_binding="+original_p34_binding]
    if file is not None:args+=["-f",str(file)]
    result=subprocess.run(args,input=statement,text=True,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout)
    if result.returncode:
        print(result.stdout,flush=True)
        print(result.stderr,flush=True)
        raise AssertionError("PostgreSQL assembly or authorization failed: "+str(file or db))
    return result.stdout.strip()
def ensure(value,message):
    if not value:raise AssertionError(message)
# The original workspace runner already executed all 42 original and V4 SQL regressions.
# This second fresh DB uses actual channel/delivery and Telegram tables instead
# of the two minimal stand-ins; do not replay stand-in-dependent inserts here.
manifest=json.loads((HERE/"channel-workspace-assembly.json").read_text())
workspace=json.loads((HERE/"workspace-ordered-assembly.json").read_text())
extended=json.loads((HERE/"p2-p3-integrated-assembly.json").read_text())
front=(ROOT/extended["frontend"]).read_text()
a2=front.index("      - name: Verify channel administrator access and audit in disposable PostgreSQL")
b2=front.index("# Second disposable DB models the deployed legacy schema",a2)
ensure(re.findall(r"< (supabase/operations/v4-offchain-[a-z0-9.-]+\.sql)",front[a2:b2])==extended["p2"],"P2/P3 source order drift")
data_source=(ROOT/extended["contracts"]).read_text()
da=data_source.index("      - name: Verify listing admission, historical versions and proven sales")
db=data_source.index("      - name: Verify atomic dormant V4 production database integration",da)
ds=data_source[da:db]
data_order=re.search(r"for f in (.*?); do",ds).group(1).split()
excluded={"supabase/operations/"+n+".sql" for n in ("v4-telegram-login","v4-offchain-channels","v4-offchain-orders","v4-offchain-delivery")}
ensure([p for p in data_order if p not in excluded]==extended["preData"]+extended["rates"],"data foundation source order drift")
fixture="\n".join(line.removeprefix("          ") for line in re.search(r"<<'SQL'\n([\s\S]*?)\n\s*SQL",ds).group(1).splitlines()).replace("ALTER ROLE service_role BYPASSRLS;\n","")
ensure(fixture==extended["sourceDataFixture"],"data foundation fixture drift")
source=(ROOT/manifest["source"]).read_text()
a=source.index("      - name: Test channel recipient, delivery and cancellation ledger")
b=source.index("      - name: Type-check S09 Supabase signer",a)
core=re.search(r"for f in (.*?); do",source[a:b]).group(1).split()
ensure(core==manifest["core"] and len(core)==19,"channel CI order drift")
generator=(ROOT/manifest["atomicInstaller"]).read_text()
modules=["supabase/operations/v4-offchain-"+x+".sql" for x in json.loads(re.search(r"const names=(\[[^\n]+\]);",generator).group(1))]
ensure(modules==manifest["modules"] and len(modules)==13,"atomic channel installer drift")
ensure(psql("r5_lab","select current_database()||':'||current_user;")=="r5_lab:r5_lab","wrong lab")
ensure(psql("r5_lab","select count(*) from pg_database where datname='r5_channel_workspace_lab';")=="0","refusing existing channel lab")
psql("r5_lab","create database r5_channel_workspace_lab template template0;")
def run(rel):
    path=ROOT/rel
    ensure(path.is_file() and (path.resolve().parent==ROOT/"supabase/operations" or rel=="supabase/migrations/20261204050000_add_marketplace_v3_mainnet_order_projection.sql"),"unexpected SQL path")
    print("RUN channel/workspace SQL",rel,flush=True)
    # Four legacy test-local proof stubs have a three-column return type.
    # Adapt only the synthetic return shape to match the existing four-column
    # workspace fixture. Preserve every original assertion and transaction boundary.
    adapted={
        "v4-offchain-reservation-p2.test.sql":"'-239'::text,now()+interval '1 hour'",
        "v4-offchain-purchase-intents.test.sql":"'-239'::text,now()+interval '1 hour'",
        "v4-offchain-payment-eligibility.test.sql":"'-239'::text,now()+interval '1 hour'",
        "v4-offchain-signing-jobs.test.sql":"'-239'::text,max(t.expires_at)",
    }
    if path.name in adapted:
        sql=path.read_text()
        shape="returns table(wallet_address text,network text,proof_expires_at timestamptz)"
        expr=adapted[path.name]
        # The signing regression intentionally commits the synthetic prerequisites
        # consumed by the original signing/payment-attempt races and later SQL.
        boundary="commit;" if path.name=="v4-offchain-signing-jobs.test.sql" else "rollback;"
        ensure(sql.count(shape)==1 and sql.count(expr)==1 and sql.strip().endswith(boundary) and sql.count("\n"+boundary)==1,"legacy test proof shape drift")
        sql=sql.replace(shape,"returns table(wallet_address text,network text,verified_at timestamptz,proof_expires_at timestamptz)").replace(expr,expr.replace("'-239'::text,","'-239'::text,now(),"))
        psql(LAB,sql)
        print("PASS original regression with four-column synthetic proof shape",path.name,flush=True)
    else:
        psql(LAB,file=path)
# Execute the original historical races with their exact SQL and assertions.
# Pin reviewed scripts and replace only the Docker-to-psql transport, plus the
# intent script's synthetic proof return shape. No external container or API.
race_sources={
    "signing-job":"d919deda2c64161c772a220278101e42e9f56938",
    "payment-attempt":"fcfdc3c0ec22611c9544a0171e923e9cd3116c3d",
    "chain-evidence":"ed98b6de167d5bdf5cdab4ff4d3bd3b899678a78",
    "order-candidate":"1f3798c7b507097a0d625fb3613564ad48c7c724",
    "candidate-cancel":"720f58e36b60916889930ef1b13cc92f260f0428",
    "candidate-quarantine":"fc8be3088ca0b2138fe6cc1d87edc6a960b48872",
    "intent":"4dbf33c94f380ec4fb49e917efff3cc728053b44",
}
def run_race(name):
    ensure(name in race_sources,"unexpected historical race")
    ensure(psql(LAB,"select current_database()||':'||current_user;")==LAB+":r5_lab","wrong race lab")
    raw=(ROOT/"scripts"/("check-offchain-"+name+"-parallel.sh")).read_bytes()
    blob=hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
    ensure(blob==race_sources[name],"historical race source drift: "+name)
    script=raw.decode("utf-8")
    old='docker exec -i "$db" psql -h 127.0.0.1 -U postgres -d postgres'
    ensure(script.count(old)==1,"historical race transport drift")
    script=script.replace(old,"psql -h 127.0.0.1 -p 5432 -U r5_lab -d r5_channel_workspace_lab")
    ensure("docker exec" not in script,"unadapted historical race transport")
    if name=="intent":
        shape="returns table(wallet_address text,network text,proof_expires_at timestamptz)"
        expr="end,'-239'::text,now()+interval '1 hour'"
        ensure(script.count(shape)==1 and script.count(expr)==1,"intent proof shape drift")
        script=script.replace(shape,"returns table(wallet_address text,network text,verified_at timestamptz,proof_expires_at timestamptz)").replace(expr,"end,'-239'::text,now(),now()+interval '1 hour'")
    race_env={**env,"CI":"true","PGDATABASE":LAB}
    for key in ("BASH_ENV","ENV"):race_env.pop(key,None)
    print("RUN original historical race",name,flush=True)
    subprocess.run(["bash","--noprofile","--norc","-s","--","channel-admin-ci-r5-workspace"],input=script,text=True,env=race_env,cwd=ROOT,check=True,timeout=180)
    print("PASS original historical race",name,flush=True)
try:
    ensure(psql(LAB,"select current_database()||':'||current_user;")==LAB+":r5_lab","wrong lab")
    ensure(psql(LAB,"select rolbypassrls from pg_roles where rolname='service_role';")=="t","expected isolated service fixture role")
    installed=0
    fixture_count=0
    for entry in workspace["candidatePlan"]:
        if "fixture" in entry:
            sql=entry["fixture"]
            if fixture_count==0:
                old="CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL);"
                ensure(sql.count(old)==1,"auth fixture drift")
                psql(LAB,sql.replace(old,"CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);"))
                for rel in core+manifest["extras"]:run(rel)
                # Actual source relations before workspace source views.
                psql(LAB,extended["sourceDataFixture"])
                for rel in extended["preData"]:run(rel)
            else:
                # Actual tables already exist BEFORE CREATE VIEW attention_sources.
                for old in (
                    "CREATE TABLE public.v4_offchain_delivery(order_id uuid PRIMARY KEY,network_global_id integer,state text,observation text,observed_at timestamptz);",
                    "CREATE TABLE public.v4_telegram_identities(session_id uuid PRIMARY KEY,actor uuid,telegram_id text,verified_at timestamptz,expires_at timestamptz);",
                    "CREATE TABLE public.marketplace_v3_mainnet_orders(id uuid PRIMARY KEY,network_global_id integer,payment_state text,nft_delivery_state text,reserve_state text,settlement_state text);",
                    "CREATE TABLE public.v4_nft_listing_conflicts(asset_raw text PRIMARY KEY,fixed_count bigint,auction_count bigint,pending_request_count bigint);",
                    "CREATE TABLE public.v4_auction_listing_requests(id uuid PRIMARY KEY,state text);",
                    "CREATE TABLE public.v4_nft_auctions(id uuid PRIMARY KEY,network_global_id integer,state text,operations_hold boolean);",
                ):
                    if old in sql:
                        ensure(sql.count(old)==1,"stand-in fixture drift")
                        sql=sql.replace(old,"")
                psql(LAB,sql)
            fixture_count+=1
        elif not entry["file"].endswith(".test.sql"):
            run(entry["file"])
            installed+=1
    ensure(installed==58 and fixture_count==4,"integrated workspace installation count")
    run(manifest["root"])
    ensure(psql(LAB,"select to_regnamespace('v4_channel_admin_private') is null;")=="t","unexpected admin schema")
    # The existing installer is a generator only; execute its exact emitted
    # transaction exclusively in this fresh lab. Prove active-order preflight
    # refusal and absence of partially installed objects before success.
    sql=subprocess.run(["node",str(ROOT/manifest["atomicInstaller"])],cwd=ROOT,text=True,capture_output=True,check=True,timeout=30).stdout
    ensure(sql.strip().lower().startswith("begin;") and sql.strip().lower().endswith("commit;"),"installer transaction missing")
    psql(LAB,"insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100990001','990001','fixtureguard','Fixture guard');insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano) values('f1000000-0000-4000-8000-000000000001',gen_random_uuid(),'-100990001','fixtureguard','990001','990002','0:'||repeat('a',64),'0:'||repeat('b',64),'fixturebuyer',100);")
    refused=subprocess.run(BASE+["-d",LAB],input=sql,text=True,env=env,capture_output=True,timeout=90)
    ensure(refused.returncode!=0 and "Active channel orders" in refused.stderr,"active-order install must fail with exact preflight")
    ensure(psql(LAB,"select to_regnamespace('v4_channel_admin_private') is null;")=="t","partial schema after rejected installer")
    psql(LAB,"delete from public.v4_offchain_orders where id='f1000000-0000-4000-8000-000000000001';delete from public.v4_offchain_channels where chat_id='-100990001';")
    psql(LAB,sql)
    print("PASS actual atomic channel installer 13 modules; active-order refusal and no partial schema",flush=True)
    for rel in manifest["post"]:run(rel)
    psql(LAB,file=HERE/"channel-workspace-assembly.test.sql")
    for rel in extended["additional"][:2]:run(rel)
    # Match the original frontend CI order, including committed synthetic
    # prerequisites and multi-connection races. Entire lab is dropped below.
    race_after={
        "v4-offchain-signing-jobs.test.sql":("signing-job",),
        "v4-offchain-payment-attempts.sql":("payment-attempt",),
        "v4-offchain-order-candidate-security.test.sql":("chain-evidence","order-candidate","candidate-cancel"),
        "v4-offchain-order-candidate-final-security.test.sql":("candidate-quarantine","intent"),
    }
    ensure(re.findall(r"bash scripts/check-offchain-([a-z-]+)-parallel\.sh",front[a2:b2])==list(race_sources),"historical race source order drift")
    original_p34_binding=None
    for rel in extended["p2"]:
        run(rel)
        if rel=="supabase/operations/v4-offchain-admission-registry.sql":run(extended["additional"][2])
        for name in race_after.get(Path(rel).name,()):
            run_race(name)
            if name=="payment-attempt":
                # Capture the sole original attempt immediately after P3.4.
                # P3.5 deliberately clones quote hashes into new reviews and
                # intents; later filtering by quoteHash is not unique.
                ensure(original_p34_binding is None,"P3.4 binding captured twice")
                original_p34_binding=psql(LAB,"""select p.attempt_id::text||':'||p.review_id::text||':'||p.intent_id::text
                    from public.v4_offchain_payment_attempts p
                    join public.v4_offchain_signing_jobs sj on sj.review_id=p.review_id
                    join public.v4_offchain_purchase_intents pi on pi.id=p.intent_id
                    where p.buyer_actor='10000000-0000-4000-8000-000000000331'
                    and p.buyer_id='999003301' and pi.buyer_actor=p.buyer_actor
                    and pi.buyer_telegram_id=p.buyer_id and pi.chat_id='-100999003301'
                    and sj.request->>'quoteHash'=repeat('d',64)
                    and sj.request->>'reviewId'=p.review_id::text
                    and sj.snapshot->>'intent_id'=p.intent_id::text;""")
                ensure(re.fullmatch(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?::[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}){2}",original_p34_binding) is not None,"expected one original P3.4 attempt/review/intent binding")
                print("PASS captured exact original P3.4 attempt/review/intent binding before historical clones",flush=True)
    ensure(original_p34_binding is not None,"original P3.4 race binding missing")
    # Rate triggers are installed after legacy synthetic listing scenarios.
    # Run their original positive/negative regression with fixture-only rate;
    # leave the cache empty and never invoke a production enable script.
    for rel in extended["rates"]:run(rel)
    psql(LAB,file=HERE/"p2-p3-cross-source.test.sql")
    print("PASS integrated P2/P3 "+str(len(extended["p2"]))+" source SQL steps, data foundation and final candidate role matrix",flush=True)
    # Reuse exact reviewed lifecycle/owner SQL only after the historical tests.
    # All objects and synthetic rows are confined to this force-dropped DB.
    # Shared invoker readers are inventoried before closure, not silently
    # granted a broad read or claimed to be migrated.
    print(psql(LAB,file=HERE/"integrated-oauth-inventory.test.sql"),flush=True)
    # P3.4 has already installed the actual constrained evidence relations.
    # Do not recreate, drop, truncate, or replace them with fixture DDL.
    evidence_tables=("v4_offchain_test_wallet_challenges","v4_offchain_test_wallet_proofs")
    expected_columns={
        evidence_tables[0]:"payload:text,buyer_actor:uuid,buyer_session:uuid,buyer_id:text,buyer_verified_at:timestamp with time zone,issued_at:timestamp with time zone,expires_at:timestamp with time zone",
        evidence_tables[1]:"payload:text,wallet:text,verified_at:timestamp with time zone,expires_at:timestamp with time zone",
    }
    def evidence_constraints(name):
        return psql(LAB,"select coalesce(string_agg(c.contype::text||':'||pg_get_constraintdef(c.oid), E'\\n' order by c.contype,pg_get_constraintdef(c.oid)),'') from pg_constraint c where c.conrelid='public."+name+"'::regclass;")
    def evidence_rows(name):
        return psql(LAB,"select count(*)::text||':'||md5(coalesce(string_agg((to_jsonb(t)-'revoked_at')::text,E'\\n' order by payload),'')) from public."+name+" t;")
    def evidence_shape(name):
        return psql(LAB,"select c.relrowsecurity::text||':'||c.relforcerowsecurity::text||':'||coalesce((select string_agg(a.attname||':'||format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text,',' order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and a.attname<>'revoked_at'),'') from pg_class c where c.oid='public."+name+"'::regclass;")
    before={}
    shapes={}
    for name in evidence_tables:
        ensure(psql(LAB,"select count(*) from pg_class c where c.oid=to_regclass('public."+name+"') and c.relkind='r' and c.relrowsecurity;")=="1","actual P3.4 evidence table/RLS missing: "+name)
        columns=psql(LAB,"select string_agg(attname||':'||format_type(atttypid,atttypmod),',' order by attnum) from pg_attribute where attrelid='public."+name+"'::regclass and attnum>0 and not attisdropped and attnotnull;")
        ensure(columns==expected_columns[name],"actual P3.4 evidence columns drift: "+name)
        ensure(psql(LAB,"select count(*) from pg_attribute where attrelid='public."+name+"'::regclass and attnum>0 and not attisdropped;")==str(len(expected_columns[name].split(","))),"unexpected evidence columns: "+name)
        constraints=evidence_constraints(name)
        ensure("p:PRIMARY KEY (payload)" in constraints and constraints.count("c:CHECK")==2,"actual P3.4 evidence constraints drift: "+name)
        if name==evidence_tables[0]:
            ensure("offchain-test-v1:" in constraints and "issued_at" in constraints and "00:02:00" in constraints,"actual challenge constraints drift")
        else:
            ensure("FOREIGN KEY (payload) REFERENCES v4_offchain_test_wallet_challenges(payload) ON DELETE RESTRICT" in constraints and "verified_at" in constraints and "00:05:00" in constraints and "0:[0-9a-f]" in constraints,"actual proof constraints drift")
        shapes[name]=evidence_shape(name)
        before[name]=(psql(LAB,"select 'public."+name+"'::regclass::oid;"),constraints,evidence_rows(name))
    print("PASS actual P3.4 constrained evidence relations reused; no fixture replacement",flush=True)
    for rel in ("supabase/operations/v4-telegram-login-avatar.sql","supabase/operations/v4-telegram-login-photo-url.sql"):
        run(rel)
    def replay_review(name):
        body=(HERE/name).read_text()
        # PostgreSQL roles are cluster-global; the primary lab has already
        # created these roles. Reuse only exact reviewed restricted attributes.
        pattern=r"^create role (r5_[a-z_]+) nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;$"
        for match in re.finditer(pattern,body,re.M):
            role=match.group(1)
            ensure(role in ("r5_claim_owner","r5_native_owner","r5_oauth_lifecycle_owner","r5_wallet_lifecycle_owner"),"unexpected shared role")
            ensure(psql(LAB,"select count(*) from pg_roles r where rolname='"+role+"' and not (rolcanlogin or rolsuper or rolcreatedb or rolcreaterole or rolinherit or rolreplication or rolbypassrls) and not exists(select 1 from pg_auth_members m where m.member=r.oid or m.roleid=r.oid);")=="1","shared restricted role drift: "+role)
        body=re.sub(pattern,"",body,flags=re.M)
        psql(LAB,body)
    for name in ("review-only.sql","lifecycle.review.sql","server-admission.review.sql","oauth.review.sql","oauth-locked.review.sql","oauth-claim-owner.review.sql","lifecycle-owners.review.sql"):
        replay_review(name)
    # Both legacy OAuth and direct identity DML are denied in the actual
    # cross-business assembly, not just the earlier minimal fixture.
    print(psql(LAB,file=HERE/"oauth-locked.test.sql"),flush=True)
    profile=(HERE/"profile-scope.review.sql").read_text()
    old="current_database()<>'r5_lab'"
    ensure(profile.count(old)==1,"profile fixture database guard drift")
    profile=profile.replace(old,"current_database()<>'r5_channel_workspace_lab'")
    # The original profile test rolls back installation and all its rows.
    print(psql(LAB,profile+"\n"+(HERE/"profile-scope.test.sql").read_text()),flush=True)
    ensure(psql(LAB,"select to_regprocedure('public.r5_profile_lookup(uuid,uuid)') is null and not exists(select 1 from pg_roles where rolname='r5_profile_owner');")=="t","profile rollback residual")
    print(psql(LAB,file=HERE/"integrated-oauth-closure.test.sql"),flush=True)
    psql(LAB,file=HERE/"business-reader-scope.review.sql")
    print(psql(LAB,file=HERE/"business-reader-scope.test.sql",original_p34_binding=original_p34_binding),flush=True)
    psql(LAB,file=HERE/"business-intent-scope.review.sql")
    print(psql(LAB,file=HERE/"business-intent-scope.test.sql"),flush=True)
    ensure(psql(LAB,"select not exists(select 1 from public.v4_offchain_purchase_intents where chat_id in ('-100999002011','-100999002012')) and not exists(select 1 from auth.sessions where id in ('f5000000-0000-4000-8000-000000000011','f5000000-0000-4000-8000-000000000012','f5000000-0000-4000-8000-000000000013'));")=="t","intent fixture rollback residual")
    ensure(psql(LAB,"select not exists(select 1 from public.v4_listing_rate_snapshots where source='channel' and asset_key in ('telegram:chat:-100999002011','telegram:chat:-100999002012')) and not exists(select 1 from public.v4_spot_rate_cache);")=="t","intent fixture rate rollback residual")
    psql(LAB,file=HERE/"business-wallet-channel-scope.review.sql")
    print(psql(LAB,file=HERE/"business-wallet-channel-scope.test.sql"),flush=True)
    ensure(psql(LAB,"select not exists(select 1 from public.v4_offchain_channels where chat_id in ('-100999006101','-100999006103')) and not exists(select 1 from private.v4_offchain_wallet_accounts where telegram_id in ('999006101','999006102','999006103')) and not exists(select 1 from auth.sessions where id::text like 'f6000000-0000-4000-8000-%') and not exists(select 1 from private.wallet_identity_sessions where auth_user_id in ('10000000-0000-4000-8000-000000000611','10000000-0000-4000-8000-000000000612'));")=="t","wallet channel fixture rollback residual")
    # R6.2-A: preserve the earlier rollback test, then install exactly the
    # reviewed profile source in the isolated assembled DB. Re-run its actual
    # OAuth/claim/save/logout/expiry tests in a fresh rollback transaction.
    ensure(psql(LAB,"select not exists(select 1 from pg_roles where rolname='r5_profile_owner');")=="t","persistent profile role preflight")
    psql(LAB,profile+"\ncommit;")
    print(psql(LAB,"begin;\n"+(HERE/"profile-scope.test.sql").read_text()),flush=True)
    print(psql(LAB,file=ROOT/"tests/r6-baseline-inventory/profile-persistent.test.sql"),flush=True)
    ensure(psql(LAB,"select count(*) from pg_proc p where p.oid in (to_regprocedure('public.r5_profile_lookup(uuid,uuid)'),to_regprocedure('public.r5_avatar_claim(uuid,uuid,text,timestamptz)'),to_regprocedure('public.r5_avatar_save(uuid,uuid,text,timestamptz,timestamptz,text)'));")=="3","persistent profile RPC missing")
    ensure(psql(LAB,"select not exists(select 1 from auth.sessions where id::text like 'f3000000-0000-4000-8000-%') and not exists(select 1 from public.v4_telegram_identities where actor::text like 'f3000000-0000-4000-8000-%');")=="t","persistent profile fixture residual")
    print("PASS R6.2-A three profile RPCs remain installed after positive/negative rollback; no synthetic profile residual",flush=True)
    # R6.2-B candidate overlay, after all historical regressions and persistent profile.
    psql(LAB,file=ROOT/"tests/r6-baseline-inventory/order-scope.review.sql")
    order_wallet_lookup=psql(LAB,"select md5(pg_get_functiondef('public.get_current_ton_wallet_identity(uuid)'::regprocedure));")
    ensure(len(order_wallet_lookup)==32,"historical wallet helper fingerprint missing")
    print(psql(LAB,file=ROOT/"tests/r6-baseline-inventory/order-scope.test.sql"),flush=True)
    ensure(psql(LAB,"select md5(pg_get_functiondef('public.get_current_ton_wallet_identity(uuid)'::regprocedure));")==order_wallet_lookup,"R6 B synthetic wallet lookup rollback drift")
    ensure(psql(LAB,"select not exists(select 1 from private.wallet_identity_sessions where auth_user_id::text like 'f7000000-%');")=="t","R6 B wallet fixture rollback residual")
    print("PASS R6 B synthetic wallet lookup restored and wallet fixture rolled back",flush=True)
    ensure(psql(LAB,"select not exists(select 1 from public.v4_offchain_orders where id::text like 'f7000000-%') and not exists(select 1 from public.v4_offchain_channels where chat_id in ('-100999007101','-100999007102','-100999007103','-100999007104','-100999007105')) and not exists(select 1 from auth.sessions where id::text like 'f7000000-%');")=="t","R6 B fixture rollback residual")
    psql(LAB,file=ROOT/"tests/r6-baseline-inventory/pilot-cancel-scope.review.sql")
    import runpy
    runpy.run_path(str(ROOT/"tests/r6-baseline-inventory/pilot-cancel-race.py"))["run"](psql,LAB,BASE,env,ROOT)
    ensure(psql(LAB,"select not exists(select 1 from public.v4_offchain_orders where buyer_telegram_id='999008101') and not exists(select 1 from auth.sessions where id::text like 'f8000000-%');")=="t","R6 B race escaped clone")
    # R6.2-C first candidate: exact captured original attempt and rollback-only proof fixture.
    psql(LAB,file=ROOT/"tests/r6-baseline-inventory/payment-proof-scope.review.sql")
    ensure(re.fullmatch(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?::[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}){2}",original_p34_binding) is not None,"C original attempt binding invalid")
    print(psql(LAB,"begin;\nselect set_config('r6.c.original_binding','"+original_p34_binding+"',true);\n"+(ROOT/"tests/r6-baseline-inventory/payment-proof-scope.test.sql").read_text()),flush=True)
    ensure(psql(LAB,"select not exists(select 1 from auth.sessions where id::text like 'f9000000-%') and not exists(select 1 from public.v4_offchain_test_wallet_challenges where buyer_session::text like 'f9000000-%');")=="t","R6 C fixture rollback residual")
    # C pair candidate and exact full synthetic fixture chain, rollback only.
    psql(LAB,file=ROOT/"tests/r6-baseline-inventory/eligibility-pair-scope.review.sql")
    pair_wallet_lookup=psql(LAB,"select md5(pg_get_functiondef('public.get_current_ton_wallet_identity(uuid)'::regprocedure));")
    print(psql(LAB,file=ROOT/"tests/r6-baseline-inventory/eligibility-pair-scope.test.sql"),flush=True)
    ensure(psql(LAB,"select md5(pg_get_functiondef('public.get_current_ton_wallet_identity(uuid)'::regprocedure));")==pair_wallet_lookup,"R6 C pair wallet helper rollback drift")
    ensure(psql(LAB,"select not exists(select 1 from auth.sessions where id::text like 'fa000000-%') and not exists(select 1 from public.v4_offchain_channels where chat_id='-100999010101') and not exists(select 1 from public.v4_offchain_payment_attempts where buyer_actor::text like 'fa000000-%') and not exists(select 1 from private.wallet_identity_sessions where auth_user_id::text like 'fa000000-%');")=="t","R6 C pair fixture rollback residual")
    psql(LAB,file=ROOT/"tests/r6-baseline-inventory/pair-lifecycle-pilot.review.sql")
    runpy.run_path(str(ROOT/"tests/r6-baseline-inventory/pair-lifecycle-race.py"))["run"](psql,LAB,BASE,env,ROOT)
    ensure(psql(LAB,"select not exists(select 1 from auth.sessions where id::text like 'fa000000-%') and not exists(select 1 from public.v4_offchain_channels where chat_id in ('-100999010101','-100999010201','-100999010202'));")=="t","R6 C pair race escaped clone")
    psql(LAB,file=ROOT/"tests/r6-baseline-inventory/native-import-scope.review.sql")
    print(psql(LAB,file=ROOT/"tests/r6-baseline-inventory/native-import-scope.test.sql"),flush=True)
    ensure(psql(LAB,"select not public.v4_offchain_native_import_enabled() and not public.v4_offchain_group_trade_enabled() and not exists(select 1 from auth.sessions where id::text like 'fb000000-%') and not exists(select 1 from public.v4_offchain_channels where chat_id in ('-100999011101','-100999011102','-100999011103')) and not exists(select 1 from private.v4_offchain_wallet_accounts where telegram_id in ('999011101','999011102')) and not exists(select 1 from private.wallet_identity_sessions where auth_user_id::text like 'fb000000-%');")=="t","R6 D native import fixture rollback residual")
    ensure(psql("r5_lab","select count(*) from pg_roles where rolname='r6_alert_owner';")=="0","unexpected existing D alert owner")
    psql(LAB,file=ROOT/"tests/r6-baseline-inventory/auction-alert-scope.review.sql")
    print(psql(LAB,file=ROOT/"tests/r6-baseline-inventory/auction-alert-scope.test.sql"),flush=True)
    ensure(psql(LAB,"select not exists(select 1 from auth.sessions where id::text like 'fc000000-%') and not exists(select 1 from public.v4_nft_auctions where id::text like 'fc000000-%') and not exists(select 1 from public.v4_auction_alert_outbox where auction_ref::text like 'fc000000-%') and not exists(select 1 from public.v4_auction_alert_preferences where actor::text like 'fc000000-%') and not exists(select 1 from private.wallet_identity_sessions where auth_user_id::text like 'fc000000-%');")=="t","R6 D alert fixture rollback residual")
    runpy.run_path(str(ROOT/"tests/r6-baseline-inventory/native-alert-race.py"))["run"](psql,LAB,BASE,env,ROOT)
    ensure(psql(LAB,"select not public.v4_offchain_native_import_enabled() and not exists(select 1 from auth.sessions where id::text like 'fb000000-%' or id::text like 'fc000000-%') and not exists(select 1 from public.v4_offchain_channels where seller_telegram_id='999011101') and not exists(select 1 from public.v4_auction_alert_outbox where auction_ref::text like 'fc000000-%');")=="t","R6 D native/alert race escaped clone")
    for name,(oid,constraints,rows) in before.items():
        ensure(evidence_shape(name)==shapes[name],"original evidence columns/RLS changed: "+name)
        ensure(psql(LAB,"select 'public."+name+"'::regclass::oid;")==oid and evidence_constraints(name)==constraints and evidence_rows(name)==rows,"actual P3.4 evidence identity/constraints/rows changed: "+name)
    print("PASS integrated OAuth lifecycle and profile source replay; actual business schema, restricted owners and preserved P3.4 evidence tables",flush=True)
    # Recheck effective workspace ACLs in the integrated DB, rather than
    # trusting the preceding workspace-only assembly. No new role grant.
    names=workspace["expectedSignatures"]
    signatures=",".join("('public."+n+"("+sig+")')" for n,sig in names.items())
    q="""select count(*) from (values """+signatures+""") v(sig)
    join pg_proc p on p.oid=to_regprocedure(v.sig)
    where p.prosecdef and p.proconfig @> array['search_path='||chr(34)||chr(34)]
      and has_function_privilege('authenticated',p.oid,'EXECUTE')
      and not has_function_privilege('anon',p.oid,'EXECUTE')
      and not has_function_privilege('service_role',p.oid,'EXECUTE')
      and not exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='authenticated')) or (x.grantee<>p.proowner and x.is_grantable)));"""
    ensure(psql(LAB,q)=="64","integrated workspace effective ACL changed")
    ensure(psql(LAB,"select not public.v4_offchain_group_trade_enabled() and not public.v4_offchain_native_import_enabled() and not exists(select 1 from public.v4_offchain_orders) and not exists(select 1 from public.v4_offchain_delivery);")=="t","fixture data or closed gate changed")
    print("PASS integrated channel/workspace schema, 64 effective RPC ACLs, actual root and object-level regression; all test orders rolled back",flush=True)
    # R6.1 inventory only: run after all accepted candidate regressions, before forced cleanup.
    import runpy
    runpy.run_path(str(ROOT/"tests/r6-baseline-inventory/collect.py"))["collect"](psql,LAB,ROOT)
finally:
    psql("r5_lab","drop database r5_channel_workspace_lab with (force);")
    ensure(psql("r5_lab","select count(*) from pg_database where datname='r5_channel_workspace_lab';")=="0","channel lab cleanup failed")
    # The profile owner is cluster-global; remove only the disposable role
    # created by this assembly after its database has been removed.
    if psql("r5_lab","select count(*) from pg_roles where rolname='r5_profile_owner';")=="1":
        psql("r5_lab","drop role r5_profile_owner;")
    ensure(psql("r5_lab","select count(*) from pg_roles where rolname='r5_profile_owner';")=="0","persistent profile owner cleanup failed")
    if psql("r5_lab","select count(*) from pg_roles where rolname='r6_alert_owner';")=="1":
        psql("r5_lab","drop role r6_alert_owner;")
    ensure(psql("r5_lab","select count(*) from pg_roles where rolname='r6_alert_owner';")=="0","D alert role cleanup failed")
    print("PASS isolated channel/workspace database removed",flush=True)
