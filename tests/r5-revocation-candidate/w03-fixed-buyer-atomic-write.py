#!/usr/bin/env python3
"""W03-B2: real DB transaction and ACL tests, only in the disposable candidate CI."""
import base64
import binascii
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import time

# Reuse the accepted W03-A CI environment guard and psql/process helpers,
# without modifying that historical source or running its main() again.
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("w03_read_lab", HERE / "w03-fixed-buyer-concurrency.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
lab.CLONE = "w03_buyer_write_" + lab.TAG
CLONE, BASE = lab.CLONE, lab.BASE
WRITER, READER = "w03_buyer_writer", "r6_fixed_buyer_reader"
SQL = HERE / "w03-fixed-buyer-atomic-write.review.sql"
# Defaults preserve the accepted B2 review-only run. The B3 isolated
# migration test reuses the exact assertions against the versioned RPC.
FN = "w03_buyer_write_review.prepare_unsigned"
HELPER = "w03_buyer_write_review.mainnet_raw"
SNAP_TYPE = "jsonb"
AUCTION_CHANGE = "listing_kind='auction'"
AUCTION_RESTORE = "listing_kind='fixed_price'"
SIG = FN + "(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,numeric,numeric,bigint,jsonb)"
INTENT = "public.marketplace_v3_mainnet_purchase_intents"
SESSION, PROOF, ORDER, RECEIPT = lab.SESSION, lab.PROOF, lab.ORDER, lab.RECEIPT
A, B, S, SB, W, W2 = lab.A, lab.actor(2), lab.S, lab.actor(4), lab.W, lab.actor(9)
WA, M = lab.WA, lab.M
WB = "'0:" + "e"*63 + "1'"
P = [f"'fd000000-0000-4000-8000-{16+i:012x}'" for i in range(10)]
PRODUCT = [9007199254741093+i for i in range(len(P))]
PRICE = 1000000000
INF = "9999-12-31 23:59:59+00"

def lit(value):
    return "'" + str(value).replace("'", "''") + "'"

def q(sql, db=None):
    try:
        return lab.query(sql, db or CLONE)
    except subprocess.CalledProcessError as e:
        raise AssertionError(f"psql failed: {e.stderr}") from e

def expect(actual, expected, label):
    lab.expect(actual, expected, label)

def friendly(raw, tag=17, wc=0):
    b = bytes((tag,wc))+bytes.fromhex(raw[2:])
    return base64.urlsafe_b64encode(b+binascii.crc_hqx(b,0).to_bytes(2,"big")).decode()

def snapshot(p):
    return q("select jsonb_build_object('id',id,'type',type::text,'price',price::text,"
             "'currency',currency::text,'status',status::text,'delivery_mode',delivery_mode::text,"
             "'listing_kind',listing_kind::text,'product_metadata',product_metadata,"
             "'marketplace_contract_address',marketplace_contract_address,"
             "'marketplace_product_id',marketplace_product_id::text,'nft_item_address',nft_item_address,"
             f"'seller_wallet_raw',seller_wallet_raw)::text from public.products where id={p};")

def args(index=0, query_id=700001, *, actor=A, session=S, identity=W, wallet=WA,
         revision=None, token=None, expiry=INF, deadline=None, aal="aal1", snap=None,
         market=None, price=PRICE, product=None):
    if market is None:
        market=M
    if revision is None:
        revision=q(f"select proof_verified_at from {PROOF} where auth_user_id={actor};")
    if token is None:
        token=q("select clock_timestamp()+interval '30 minutes';")
    if deadline is None:
        deadline=q("select floor(extract(epoch from clock_timestamp()))::bigint+240;")
    if snap is None:
        snap=snapshot(P[index])
    return (f"{actor},{session},{lit(aal)},{lit(token)},{identity},{wallet},"
            f"{lit(revision)},{lit(expiry)},{P[index]},{market},"
            f"{PRODUCT[index] if product is None else product},{price},{query_id},{deadline},{lit(snap)}::{SNAP_TYPE}")

def select_call(a):
    return f"select {FN}({a})::text;"

def outcome_call(a):
    return (f"with r as materialized(select {FN}({a}) j) "
            "select (j->>'outcome')||':'||coalesce(j->>'query_id','') from r;")

def invoke(a, expected):
    result=json.loads(q("set role service_role; "+select_call(a)))
    expect(result.get("outcome"),expected,"outcome")
    expect(result.get("maySign"),False,"never sign")
    expect(result.get("mayBroadcast"),False,"never broadcast")
    if expected=="denied":
        expect(set(result),{"outcome","maySign","mayBroadcast"},"no denied identifiers")
    else:
        assert result["intent_id"] and result["query_id"] and result["deadline_seconds"]
    return result

def total(index=None):
    return q(f"select count(*) from {INTENT} where catalog_product_id" +
             (f"={P[index]};" if index is not None else f"<>{lab.C};"))

def no_write(a,label,index=None):
    before=total(index)
    invoke(a,"denied")
    expect(total(index),before,label+" unchanged rows")
    print("PASS",label,flush=True)

def fail_sql(sql, needle="permission denied"):
    r=subprocess.run(lab.PSQL+["-c",sql],env=lab.env(CLONE),text=True,
                     capture_output=True,timeout=20)
    if r.returncode==0 or needle not in r.stderr:
        raise AssertionError(f"expected SQL denial {needle!r}, got {r.returncode}: {r.stderr}")

def race(label,held,waiting,expected_held,expected_waiting,before_release=None,release="commit"):
    """Prove an actual blocker edge; rollback release also tests INSERT wait."""
    assert release in ("commit","rollback")
    holder_app,waiter_app="w03_b2_hold_"+lab.TAG,"w03_b2_wait_"+lab.TAG
    holder=subprocess.Popen(lab.PSQL,env=lab.env(CLONE,holder_app),stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE,text=True,bufsize=1)
    waiter=None
    try:
        lab.send(holder,"begin; "+held)
        expect(lab.receive(holder),expected_held,label+" holder")
        waiter=subprocess.Popen(lab.PSQL+["-c",waiting],env=lab.env(CLONE,waiter_app),
                                stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        end=time.monotonic()+10
        while time.monotonic()<end:
            if waiter.poll() is not None:
                raise AssertionError(f"{label}: waiter completed before blocking {waiter.communicate()}")
            if q("select exists(select 1 from pg_stat_activity w join pg_stat_activity h "
                 "on h.pid=any(pg_blocking_pids(w.pid)) "
                 f"where w.application_name='{waiter_app}' and h.application_name='{holder_app}' "
                 "and w.datname=current_database() and h.datname=current_database());")=="t":
                break
            time.sleep(.05)
        else:
            raise AssertionError(label+": no actual blocker edge")
        if before_release:
            before_release()
        lab.send(holder,release+"; select 'released';")
        expect(lab.receive(holder),"released",label+" release")
        out,err=waiter.communicate(timeout=35)
        if waiter.returncode:
            raise AssertionError(f"{label}: waiter failed: {err}")
        expect(out.strip(),expected_waiting,label+" waiter")
        print("PASS actual blocker:",label,flush=True)
    finally:
        if waiter is not None:
            lab.stop(waiter)
        lab.stop(holder)

def expires_after(seconds=7):
    return q(f"select clock_timestamp()+interval '{seconds} seconds';")

def expire_while_blocked(exp):
    def crossing():
        expect(q(f"select clock_timestamp()<{lit(exp)}::timestamptz;"),"t","live while blocked")
        end=time.monotonic()+12
        while time.monotonic()<end:
            if q(f"select clock_timestamp()>={lit(exp)}::timestamptz;")=="t":
                return
            time.sleep(.1)
        raise AssertionError("DB clock did not cross expiry")
    return crossing

def run_tests():
    rev=q(f"select proof_verified_at from {PROOF} where auth_user_id={A};")
    native=q(f"select not_after from {SESSION} where id={S};")
    # Verify both encodings against synthetic bytes and reject checksum/network errors.
    market=M[1:-1]
    good=friendly(market)
    for v,expected in [(market,market),(good,market),(friendly(market,81),market),
                       (friendly(market,145),""),(friendly(market,17,255),""),
                       (good[:-1]+("A" if good[-1]!="A" else "B"),"")]:
        expect(q(f"select {HELPER}({lit(v)});"),expected,"address normalization")
    print("PASS synthetic TON address encodings and network/checksum rejection",flush=True)
    # ACL: test exact service entry, not a browser or a superuser definer.
    expect(q(f"select has_function_privilege('service_role','{SIG}','execute') and "
             f"not has_function_privilege('anon','{SIG}','execute') and "
             f"not has_function_privilege('authenticated','{SIG}','execute');"),"t","function ACL")
    expect(q(f"select not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole "
             f"and not rolcreatedb from pg_roles where rolname='{WRITER}';"),"t","restricted owner")
    expect(q(f"select not has_table_privilege('{WRITER}','{ORDER}','select') and "
             f"not has_table_privilege('{WRITER}','{RECEIPT}','select') and "
             f"not has_table_privilege('{WRITER}','{INTENT}','update') and "
             f"not has_table_privilege('{WRITER}','{INTENT}','delete') and "
             f"has_column_privilege('{WRITER}','{INTENT}','id','update') and "
             f"not has_column_privilege('{WRITER}','{INTENT}','state','update');"),"t","minimal table ACL")
    for role in ("anon","authenticated"):
        fail_sql(f"set role {role}; "+select_call(args()))
    fail_sql(f"set role {WRITER}; update {INTENT} set id=id where id={lab.I};","row-level security")
    fail_sql(f"set role {WRITER}; update {SESSION} set id=id where id={S};","row-level security")
    fail_sql(f"set role {WRITER}; select id from {RECEIPT};")
    print("PASS restricted RPC, role, lock-only writes and no receipt read",flush=True)

    # A true positive in a rollback-only transaction ensures negative tests
    # are not green simply because the entire entry denies all requests.
    expect(q("begin; set local role service_role; "+outcome_call(args())+" rollback;"),
           "created:700001","exact positive baseline")
    expect(total(),"0","positive rollback leaves no row")
    print("PASS exact positive baseline in rollback-only transaction",flush=True)
    # Invalid caller data cannot leave even an unsigned intent.
    for label,a in [
        ("wrong session actor",args(session=SB)),
        ("wrong AAL",args(aal="aal2")),
        ("expired token",args(token=q("select clock_timestamp()-interval '1 second';"))),
        ("wrong proof revision",args(revision=q("select clock_timestamp()-interval '1 hour';"))),
        ("wrong proof expiry",args(expiry="9998-12-31 23:59:59+00")),
        ("wrong wallet UUID",args(identity=W2)),
        ("wrong wallet address",args(wallet=WB)),
        ("wrong marketplace",args(market=WB)),
        ("wrong price",args(price=PRICE+1)),
        ("wrong chain product",args(product=PRODUCT[0]+1)),
        ("wrong catalog snapshot",args(snap="{}")),
        ("expired request deadline",args(deadline=1))]:
        no_write(a,label)
    # Even a matching snapshot cannot turn an unsupported listing into V3 escrow.
    for label,change,restore in [
        ("auction forbidden",AUCTION_CHANGE,AUCTION_RESTORE),
        ("manual listing forbidden","delivery_mode='manual'","delivery_mode='escrow'"),
        ("V4 forbidden","product_metadata=product_metadata||'{\"chain_version\":\"v4-mainnet\"}'::jsonb",
         "product_metadata=product_metadata-'chain_version'"),
        ("unsupported currency forbidden","currency='USDT'","currency='TON'"),
        ("self purchase forbidden",f"seller_wallet_raw={WA}",f"seller_wallet_raw={lit('0:'+'b'*64)}")]:
        q(f"update public.products set {change} where id={P[0]};")
        no_write(args(),label)
        q(f"update public.products set {restore} where id={P[0]};")
    q(f"update auth.users set is_anonymous=false where id={A};")
    no_write(args(),"non-anonymous actor forbidden")
    q(f"update auth.users set is_anonymous=true where id={A};")
    q(f"update {SESSION} set not_after=clock_timestamp()-interval '1 second' where id={S};")
    no_write(args(),"expired native session")
    q(f"update {SESSION} set not_after={lit(native)} where id={S};")
    # REPEATABLE READ cannot be used to evade post-wait visibility.
    expect(q("begin isolation level repeatable read; set local role service_role; "+
             outcome_call(args())+" rollback;"),"denied:","reject stale isolation")
    expect(total(),"0","all invalid cases no rows")

    # Revocation and exact proof changes acquire row locks before the write.
    race("native logout first",f"delete from {SESSION} where id={S}; select 'held';",
         "set role service_role; "+outcome_call(args(revision=rev)),"held","denied:")
    expect(total(),"0","logout no row")
    q(f"insert into {SESSION} values({S},{A},'aal1',{lit(native)});")
    race("AAL changes first",f"update {SESSION} set aal='aal2' where id={S}; select 'held';",
         "set role service_role; "+outcome_call(args(revision=rev)),"held","denied:")
    q(f"update {SESSION} set aal='aal1' where id={S};")
    race("same-expiry reproof first",
         f"update {PROOF} set proof_verified_at=proof_verified_at+interval '1 microsecond' where auth_user_id={A}; select 'held';",
         "set role service_role; "+outcome_call(args(revision=rev)),"held","denied:")
    q(f"update {PROOF} set proof_verified_at={lit(rev)} where auth_user_id={A};")
    race("catalog price changes first",
         f"update public.products set price=price+1 where id={P[0]}; select 'held';",
         "set role service_role; "+outcome_call(args()),"held","denied:")
    q(f"update public.products set price=1 where id={P[0]};")
    expect(total(),"0","no row after four revocations/substitutions")
    exp=expires_after()
    race("token expires during catalog lock",
         f"select 'held' from public.products where id={P[0]} for update;",
         "set role service_role; "+outcome_call(args(token=exp)),"held","denied:",expire_while_blocked(exp))
    expect(total(),"0","catalog wait expiry no row")
    exp=expires_after()
    q(f"update {PROOF} set proof_expires_at={lit(exp)} where auth_user_id={A};")
    race("proof expires during catalog lock",
         f"select 'held' from public.products where id={P[0]} for update;",
         "set role service_role; "+outcome_call(args(expiry=exp)),"held","denied:",expire_while_blocked(exp))
    q(f"update {PROOF} set proof_expires_at='infinity' where auth_user_id={A};")
    expect(total(),"0","proof wait expiry no row")
    # Holder takes the exact unique payment query ID in an unrelated uncommitted
    # row. Roll back the holder AFTER token expires; waiter's INSERT can now
    # succeed physically, but must roll itself back on the post-insert clock check.
    exp=expires_after()
    conflict=(f"insert into {INTENT}(catalog_product_id,requester_id,marketplace_raw,chain_product_id,"
              f"buyer_wallet_raw,price_nano,payment_query_id,deadline_seconds) values"
              f"({P[9]},{B},{M},{PRODUCT[9]},{WB},{PRICE},701111,2000000000); select 'held';")
    race("token expires during unique INSERT wait; inserted row rolled back",conflict,
         "set role service_role; "+outcome_call(args(query_id=701111,token=exp)),
         "held","denied:",expire_while_blocked(exp),release="rollback")
    expect(q(f"select count(*) from {INTENT} where payment_query_id=701111;"),"0","late insert rolled back")
    expect(total(),"0","no new rows after expiry")

    # Real simultaneous requests serialize and recover the SAME exact intention.
    race("concurrent exact actor attempts recover one ID",
         "set local role service_role; "+outcome_call(args(query_id=700001)),
         "set role service_role; "+outcome_call(args(query_id=700002)),
         "created:700001","recovered:700001")
    expect(total(0),"1","single intent")
    exact=invoke(args(query_id=700003),"recovered")
    expect(exact["query_id"],"700001","exact query recovery")
    expect(exact["intent_id"],q(f"select id from {INTENT} where catalog_product_id={P[0]};"),"exact intent ID")
    q(f"update {INTENT} set state='manual_review' where catalog_product_id={P[0]};")
    no_write(args(query_id=700004),"uncertain prior cannot be replaced",0)
    q(f"update {INTENT} set state='prepared',deadline_seconds=1 where catalog_product_id={P[0]};")
    no_write(args(query_id=700005),"expired prior cannot be replaced",0)
    # Second actor sharing the SAME proof identity has a different native
    # session and must not recover the first actor's attempt.
    q(f"insert into {PROOF}(auth_user_id,wallet_identity_id,proof_verified_at,proof_expires_at,wallet_version) "
      f"values({B},{W},{lit(rev)},'infinity','V5R1');")
    race("different actor sharing wallet serializes but gets no foreign ID",
         "set local role service_role; "+outcome_call(args(1,700011)),
         "set role service_role; "+outcome_call(args(1,700012,actor=B,session=SB)),
         "created:700011","denied:")
    expect(total(1),"1","no foreign duplicate")
    q(f"insert into private.wallet_identities(id,network,raw_address) values({W2},'-239',{WB});")
    q(f"update {PROOF} set wallet_identity_id={W2} where auth_user_id={B};")
    # Different buyer must not commercially reserve the listing.
    independent=invoke(args(1,700013,actor=B,session=SB,identity=W2,wallet=WB),"created")
    expect(independent["query_id"],"700013","independent buyer")
    expect(total(1),"2","independent buyer same listing")
    print("PASS different buyer can prepare same listing; no reservation",flush=True)
    # Limit only new creates. B's first is already committed; create four more.
    for idx in range(2,6):
        invoke(args(idx,700020+idx,actor=B,session=SB,identity=W2,wallet=WB),"created")
    no_write(args(6,700026,actor=B,session=SB,identity=W2,wallet=WB),"sixth recent intent denied",6)
    invoke(args(1,700029,actor=B,session=SB,identity=W2,wallet=WB),"recovered")
    # Existing caller's row may be committed BEFORE revoke, but no later
    # operation with that revoked session is authorized.
    race("writer first holds native session until insert commits",
         "set local role service_role; "+outcome_call(args(7,700037)),
         f"delete from {SESSION} where id={S} returning true;",
         "created:700037","t")
    expect(total(7),"1","prior committed before logout retained")
    no_write(args(7,700038,revision=rev),"revoked JWT cannot recover committed row",7)
    q(f"insert into {SESSION} values({S},{A},'aal1',{lit(native)});")
    # A duplicate catalog alias for the same on-chain product is NOT a new intent.
    q(f"update public.products set marketplace_product_id={PRODUCT[7]}, "
      f"product_metadata=jsonb_set(product_metadata,'{{v3_mainnet_product_id}}',to_jsonb('{PRODUCT[7]}'::text)) "
      f"where id={P[8]};")
    no_write(args(8,700040,product=PRODUCT[7]),"catalog alias cannot duplicate chain product",8)
    # A different current wallet cannot recover an earlier actor's attempt.
    q(f"update {PROOF} set wallet_identity_id={W2} where auth_user_id={A};")
    no_write(args(7,700039,identity=W2,wallet=WB),"wallet switch does not return old query",7)
    expect(q(f"select payment_state from {ORDER} where id={lab.O};"),"unverified","original order unchanged")
    expect(q(f"select count(*) from {RECEIPT} where order_id={lab.O};"),"1","original receipts unchanged")
    expect(q(f"select state from {INTENT} where id={lab.I};"),"observed","historical intent unchanged")
    print("PASS W03-B2 atomic unsigned review; no finality, signing, release or payment",flush=True)

def main():
    expect(q("select current_database()||':'||current_user;",BASE),BASE+":postgres","base guard")
    expect(q(f"select count(*) from pg_roles where rolname in ('{READER}','{WRITER}');","postgres"),"0","roles absent")
    q(f"create database {CLONE} template {BASE};","postgres")
    try:
        # Reuse exact historical setup fixture (definition + inserts) in CLONE.
        raw=lab.SOURCE.read_text(encoding="utf-8")
        prefix,tail=raw.split(" if has_function_privilege('anon',sig,'EXECUTE')",1)
        assert tail and prefix.count("current_database()<>'wallet_identity_test'")==1
        lab.run_script(prefix.replace("current_database()<>'wallet_identity_test'",f"current_database()<>'{CLONE}'")+
                       "\nend $test$;\ncommit;\n",CLONE)
        # Expand only disposable minimal catalog to the fields read by the real B1 handler.
        q("alter table public.products add column type text, add column price numeric, "
          "add column currency text, add column status text, add column delivery_mode text, "
          "add column listing_kind text, add column product_metadata jsonb, "
          "add column marketplace_contract_address text, add column marketplace_product_id numeric(20,0), "
          "add column nft_item_address text, add column seller_wallet_raw text;")
        market=friendly(M[1:-1])
        seller="0:"+"b"*64
        nft=friendly("0:"+"c"*64,81)
        for idx,p in enumerate(P):
            metadata=json.dumps({"v3_mainnet_product_id":str(PRODUCT[idx]),"v3_mainnet_marketplace_address":market})
            q("insert into public.products(id,type,price,currency,status,delivery_mode,listing_kind,product_metadata,"
              "marketplace_contract_address,marketplace_product_id,nft_item_address,seller_wallet_raw) values"
              f"({p},'username',1,'TON','listed','escrow','fixed_price',{lit(metadata)}::jsonb,"
              f"{lit(market)},{PRODUCT[idx]},{lit(nft)},{lit(seller)});")
        subprocess.run(lab.PSQL+["-f",str(SQL)],env=lab.env(CLONE),timeout=60,check=True)
        run_tests()
    finally:
        q(f"drop database {CLONE} with (force);","postgres")
        q(f"drop role if exists {WRITER};","postgres")
        q(f"drop role if exists {READER};","postgres")

if __name__=="__main__":
    main()
