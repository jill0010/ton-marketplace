#!/usr/bin/env python3
"""W03-B3-Read actual versioned RPC test, only on disposable candidate CI."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("w03_read_b2",HERE/"w03-fixed-buyer-atomic-write.py")
b2=importlib.util.module_from_spec(spec)
spec.loader.exec_module(b2)
lab=b2.lab
b2.CLONE=lab.CLONE="w03_buyer_status_"+lab.TAG
CLONE=b2.CLONE
MIG=HERE.parents[1]/"supabase"/"migrations"
READ=MIG/"20261220030000_w03_v3_atomic_order_status_snapshot.sql"
WRITER="w03_v3_buyer_writer"
READER="w03_v3_status_reader"
FN="public.w03_v3_order_status_snapshot"
SIG=FN+"(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,text,numeric)"
A,B,S,SB,W,WA=b2.A,b2.B,b2.S,b2.SB,b2.W,b2.WA
I,O,C=lab.I,lab.O,lab.C
I2,O2=lab.actor(9),"'fd000000-0000-4000-8000-000000000010'"
M,H=map(b2.lit,["0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5","0:878c97aade95786b00574f1edea3b371664b71c9b4f81b3dd4903237ed36be40"])
P=9007199254740993
INTENT,ORDER,RECEIPT,PROOF,SESSION=b2.INTENT,b2.ORDER,b2.RECEIPT,b2.PROOF,b2.SESSION
PROGRESS="public.marketplace_v3_mainnet_settlement_progress"
q,expect,lit=b2.q,b2.expect,b2.lit

def apply(path,should_fail=None):
    r=subprocess.run(lab.PSQL+["-f",str(path)],env=lab.env(CLONE),
                     text=True,capture_output=True,timeout=60)
    if should_fail:
        assert r.returncode and should_fail in r.stderr,r.stderr
        expect(q(f"select exists(select 1 from pg_roles where rolname='{READER}');","postgres"),"f","no partial role")
        expect(q(f"select to_regprocedure('{SIG}') is null;"),"t","no partial RPC")
        print("PASS preflight rollback:",should_fail,flush=True)
    elif r.returncode:
        raise AssertionError(r.stderr)

def tests():
    rev=q(f"select proof_verified_at from {PROOF} where auth_user_id={A};")
    exp=q(f"select not_after from {SESSION} where id={S};")
    def call(actor=A,session=S,level="aal1",token=exp,revision=rev,market=M,product=P,identity=W,wallet=WA,expiry=b2.INF):
        return f"{FN}({actor},{session},{lit(level)},{lit(token)},{identity},{wallet},{lit(revision)},{lit(expiry)},{market},{product})"
    def snap(**kwargs):
        return json.loads(q("set role service_role; select "+call(**kwargs)+";"))
    def outcome(**kwargs):
        return "set role service_role; select "+call(**kwargs)+"->>'outcome';"
    def scope(**kwargs):
        val=snap(**kwargs)
        expect(val,{"outcome":"denied"},"non-disclosing denial")
    found=snap()
    expect(found["outcome"],"found","exact native session/owner")
    expect(found["order"]["chain_product_id"],str(P),"uint64 product exact")
    expect(found["order"]["chain_order_id"],"18446744073709551615","uint64 order exact")
    expect(found["intent"]["payment_query_id"],"9007199254740994","uint64 query exact")
    expect(found["receipts"][0]["lt"],"9007199254740995","receipt lt exact")
    expect(found["progress"]["stage"],"prepared_only","progress exact")
    expect(snap(market=H)["order"]["id"],O2[1:-1],"historical namespace")
    # Same canonical wallet, distinct anonymous owner: no order existence leak.
    q(f"insert into {PROOF}(auth_user_id,wallet_identity_id,proof_verified_at,proof_expires_at,wallet_version) values({B},{W},{lit(rev)},'infinity','V5R1');")
    expect(snap(actor=B,session=SB),{"outcome":"not_found"},"same wallet other actor")
    expect(snap(actor=B,session=SB,product=P+1),{"outcome":"not_found"},"indistinguishable absence")
    for kwargs in ({"session":SB},{"level":"aal2"},{"identity":I},{"wallet":b2.WB},{"revision":"2000-01-01Z"},{"market":lab.M},{"product":18446744073709551616}):
        scope(**kwargs)
    expect(q(f"begin isolation level repeatable read; set local role service_role; select {call()}->>'outcome'; rollback;"),"denied","no stale isolation")
    expect(q(f"select has_function_privilege('service_role','{SIG}','execute') and not has_function_privilege('anon','{SIG}','execute') and not has_function_privilege('authenticated','{SIG}','execute');"),"t","RPC ACL")
    expect(q(f"select not rolcanlogin and not rolbypassrls and not rolsuper and not rolcreaterole from pg_roles where rolname='{READER}';"),"t","restricted definer")
    for role in ("anon","authenticated"):
        b2.fail_sql(f"set role {role}; select {call()};")
    b2.fail_sql(f"set role {READER}; update {ORDER} set id=id where id={O};","row-level security")
    b2.fail_sql(f"set role {READER}; update {ORDER} set payment_state='finalized' where id={O};")
    b2.fail_sql(f"set role {READER}; delete from {RECEIPT} where order_id={O};")
    b2.fail_sql(f"set role {READER}; select escrow_raw from {ORDER} where id={O};")
    read=outcome()
    b2.race("read: logout first",f"delete from {SESSION} where id={S}; select 'held';",read,"held","denied")
    q(f"insert into {SESSION} values({S},{A},'aal1',{lit(exp)});")
    b2.race("read: same-expiry reproof first",f"update {PROOF} set proof_verified_at=proof_verified_at+interval '1 microsecond' where auth_user_id={A}; select 'held';",read,"held","denied")
    q(f"update {PROOF} set proof_verified_at={lit(rev)} where auth_user_id={A};")
    b2.race("read: intent tuple substituted first",f"update {INTENT} set price_nano=price_nano+1 where id={I}; select 'held';",read,"held","denied")
    q(f"update {INTENT} set price_nano=1000000000 where id={I};")
    b2.race("read: order tuple substituted first",f"update {ORDER} set price_nano=price_nano+1 where id={O}; select 'held';",read,"held","denied")
    q(f"update {ORDER} set price_nano=1000000000 where id={O};")
    b2.race("read: progress commit before snapshot",f"update {PROGRESS} set stage='submission_uncertain' where marketplace_raw={M}; select 'held';",
      "set role service_role; select "+call()+"->'progress'->>'stage';","held","submission_uncertain")
    b2.race("read: receipt commit before snapshot",f"update {RECEIPT} set tx_success=false where order_id={O}; select 'held';",
      "set role service_role; select "+call()+"->'receipts'->0->>'tx_success';","held","false")
    q(f"update {RECEIPT} set tx_success=true where order_id={O};")
    deadline=b2.expires_after()
    b2.race("read: token expires during receipt wait",f"select 'held' from {RECEIPT} where order_id={O} for update;",
      outcome(token=deadline),"held","denied",b2.expire_while_blocked(deadline))
    holder="set local role service_role; select "+call()+"->>'outcome';"
    b2.race("read first blocks logout",holder,f"delete from {SESSION} where id={S} returning true;","found","t")
    scope()
    q(f"insert into {SESSION} values({S},{A},'aal1',{lit(exp)});")
    b2.race("read first blocks receipt FK",holder,
      f"insert into {RECEIPT}(order_id,evidence_kind,account_raw,tx_hash,message_hash,lt,tx_success) values({O},'nft_delivery',{WA},repeat('e',64),repeat('d',64),2,true) returning true;","found","t")
    old_holder="set local role service_role; select "+call(market=H)+"->>'outcome';"
    b2.race("read first blocks absent progress FK",old_holder,
      f"insert into {PROGRESS}(marketplace_raw,chain_order_id,vault_raw,statement_hash,stage) values({H},10,{WA},repeat('a',64),'prepared_only') returning true;","found","t")
    expect(snap(market=H)["progress"]["stage"],"prepared_only","new progress after commit")
    # Reconciliation state remains unchanged by reader; new rows above are
    # deliberate synthetic observer writes, not read RPC effects.
    expect(q(f"select payment_state from {ORDER} where id={O};"),"unverified","no finality mutation")
    expect(q(f"select count(*) from {RECEIPT} where order_id={O};"),"2","only explicit test inserts")
    print("PASS W03-B3-Read actual versioned snapshot and contention suite",flush=True)

def main():
    expect(q("select current_database()||':'||current_user;",lab.BASE),lab.BASE+":postgres","base guard")
    expect(q(f"select count(*) from pg_roles where rolname in ('{READER}','{WRITER}','{b2.READER}');","postgres"),"0","roles absent")
    q(f"create database {CLONE} template {lab.BASE};","postgres")
    try:
        raw=lab.SOURCE.read_text(encoding="utf-8")
        prefix,tail=raw.split(" if has_function_privilege('anon',sig,'EXECUTE')",1)
        assert tail and prefix.count("current_database()<>'wallet_identity_test'")==1
        lab.run_script(prefix.replace("current_database()<>'wallet_identity_test'",f"current_database()<>'{CLONE}'")+"\nend $test$;\ncommit;\n",CLONE)
        q("create type auth.w03_fixture_aal as enum('aal1','aal2'); "
          "alter table auth.sessions alter column aal type auth.w03_fixture_aal using aal::auth.w03_fixture_aal; "
          "create or replace function auth.uid() returns uuid language sql stable as $$select null::uuid$$; "
          "alter table public.products add column type text,add column price numeric,add column currency text,"
          "add column status text,add column updated_at timestamptz,add column created_at timestamptz not null default now();")
        for path in ("20261104022332_add_marketplace_v2_listing_metadata.sql","20261104055803_add_manual_delivery_product_orders.sql",
                     "20261104093000_add_product_metadata_for_telegram_gifts.sql","20261104130000_add_bulk_listing_fields.sql",
                     "20261207030530_persist_verified_ton_wallet_identity.sql","20261204120000_add_v3_mainnet_settlement_progress.sql"):
            apply(MIG/path)
        q("alter table public.products enable row level security;")
        apply(MIG/"20261220020000_w03_v3_atomic_unsigned_purchase_intent.sql")
        q(f"alter table {PROGRESS} disable row level security;")
        apply(READ,"missing plain RLS relation")
        q(f"alter table {PROGRESS} enable row level security;")
        q(f"create policy w03_fixture_public_update on {ORDER} for update to public using(true) with check(true);")
        # Existing two V3 namespaces with identical product ID are independent.
        q(f"update {ORDER} set marketplace_raw={M},chain_order_id=18446744073709551615,payment_query_id=9007199254740994 where id={O};"
          f"update {INTENT} set marketplace_raw={M},payment_query_id=9007199254740994 where id={I};"
          f"update {RECEIPT} set account_raw={M},lt=9007199254740995 where order_id={O};"
          f"insert into {ORDER}(id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,seller_wallet_raw,nft_item_raw,escrow_raw,price_nano,reserve_nano) "
          f"values({O2},{H},10,{P},11,{WA},'0:'||repeat('b',64),'0:'||repeat('c',64),'0:'||repeat('d',64),1000000000,200000000);"
          f"insert into {INTENT}(id,catalog_product_id,requester_id,marketplace_raw,chain_product_id,buyer_wallet_raw,price_nano,payment_query_id,deadline_seconds,state,bound_order_id) "
          f"values({I2},{C},{A},{H},{P},{WA},1000000000,11,2000000000,'observed',{O2});"
          f"insert into {PROGRESS}(marketplace_raw,chain_order_id,vault_raw,statement_hash,stage) values({M},18446744073709551615,{WA},repeat('a',64),'prepared_only');")
        apply(READ)
        tests()
    finally:
        q(f"drop database {CLONE} with (force);","postgres")
        for role in (READER,WRITER,b2.READER):
            q(f"drop role if exists {role};","postgres")

if __name__=="__main__":
    main()
