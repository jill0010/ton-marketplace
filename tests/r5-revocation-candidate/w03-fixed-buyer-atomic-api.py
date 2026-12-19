#!/usr/bin/env python3
"""W03-B3 isolated versioned RPC integration; use B2 real contention assertions."""
import base64
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

sys.dont_write_bytecode=True
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("w03_b2_lab",HERE/"w03-fixed-buyer-atomic-write.py")
b2=importlib.util.module_from_spec(spec)
spec.loader.exec_module(b2)  # triggers existing strict disposable CI connection guard
lab=b2.lab
b2.CLONE=lab.CLONE="w03_buyer_api_"+lab.TAG
b2.WRITER="w03_v3_buyer_writer"
b2.FN="public.w03_v3_prepare_unsigned"
b2.HELPER="w03_v3_buyer_private.mainnet_raw"
b2.SNAP_TYPE="text"
b2.SIG=b2.FN+"(uuid,uuid,text,timestamptz,uuid,text,timestamptz,timestamptz,uuid,text,numeric,numeric,numeric,bigint,text)"
b2.AUCTION_CHANGE="listing_kind='auction',auction_ends_at=clock_timestamp()+interval '1 day',minimum_bid=1"
b2.AUCTION_RESTORE="listing_kind='fixed_price',auction_ends_at=null,minimum_bid=null"
# Existing handler and migration contract pin, used solely as synthetic database data.
market="EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg"
b2.M="'0:"+base64.urlsafe_b64decode(market)[2:34].hex()+"'"
CLONE=b2.CLONE
MIGRATIONS=HERE.parents[1]/"supabase"/"migrations"
MIGRATION=MIGRATIONS/"20261220020000_w03_v3_atomic_unsigned_purchase_intent.sql"
q,expect,lit=b2.q,b2.expect,b2.lit
SNAP="public.w03_v3_catalog_snapshot"

def snapshot(pid):
    # Real SQL snapshot RPC — text, not a Python-reencoded JSON object.
    return q(f"set role service_role; select {SNAP}({pid});")

def apply(path,should_fail=None):
    r=subprocess.run(lab.PSQL+["-f",str(path)],env=lab.env(CLONE),text=True,
                     capture_output=True,timeout=60)
    if should_fail:
        if r.returncode==0 or should_fail not in r.stderr:
            raise AssertionError(f"expected migration preflight failure {should_fail!r}: {r.stderr}")
        expect(q("select exists(select 1 from pg_roles where rolname='w03_v3_buyer_writer');","postgres"),
               "f","failed migration left no role")
        expect(q("select to_regprocedure('public.w03_v3_catalog_snapshot(uuid)') is null;"),"t","failed migration left no RPC")
        print("PASS migration fails closed:",should_fail,flush=True)
    elif r.returncode!=0:
        raise AssertionError(f"actual migration failed: {r.stderr}")

def main():
    expect(q("select current_database()||':'||current_user;",lab.BASE),lab.BASE+":postgres","base guard")
    expect(q(f"select count(*) from pg_roles where rolname in ('{b2.READER}','{b2.WRITER}');","postgres"),"0","roles absent")
    q(f"create database {CLONE} template {lab.BASE};","postgres")
    try:
        # Native auth tables and base products are fixture-only because this
        # repo lacks a complete initial Supabase schema; run the original
        # additive catalog, identity and S09 migrations verbatim on the clone.
        raw=lab.SOURCE.read_text(encoding="utf-8")
        prefix,tail=raw.split(" if has_function_privilege('anon',sig,'EXECUTE')",1)
        assert tail and prefix.count("current_database()<>'wallet_identity_test'")==1
        lab.run_script(prefix.replace("current_database()<>'wallet_identity_test'",f"current_database()<>'{CLONE}'")+
                       "\nend $test$;\ncommit;\n",CLONE)
        q("create type auth.w03_fixture_aal as enum('aal1','aal2'); "
          "alter table auth.sessions alter column aal type auth.w03_fixture_aal using aal::auth.w03_fixture_aal; "
          "create or replace function auth.uid() returns uuid language sql stable as $$select null::uuid$$; "
          "alter table public.products add column type text,add column price numeric,add column currency text, "
          "add column status text,add column updated_at timestamptz,add column created_at timestamptz not null default now();")
        for path in ("20261104022332_add_marketplace_v2_listing_metadata.sql",
                     "20261104055803_add_manual_delivery_product_orders.sql",
                     "20261104093000_add_product_metadata_for_telegram_gifts.sql",
                     "20261104130000_add_bulk_listing_fields.sql",
                     "20261207030530_persist_verified_ton_wallet_identity.sql"):
            apply(MIGRATIONS/path)
        # Prove incompatible physical schema does not silently enable RLS or
        # partially install RPCs. Mimic a permissive public update policy to
        # prove restrictive lock-only policy still wins.
        apply(MIGRATION,"missing plain RLS relation public.products")
        q("alter table public.products enable row level security;")
        q("alter table public.products alter column price type double precision;")
        apply(MIGRATION,"incompatible column public.products.price")
        q("alter table public.products alter column price type numeric;")
        q(f"create policy w03_fixture_public_update on {b2.INTENT} for update to public using(true) with check(true); "
          f"create policy w03_fixture_public_update on {b2.SESSION} for update to public using(true) with check(true);")
        # Distinct NFT addresses retain original unique index; two different
        # friendly encodings can represent the same chain marketplace (alias race).
        for idx,pid in enumerate(b2.P):
            nft=b2.friendly("0:"+format(0xc000+idx,"064x"),81)
            stored_market=b2.friendly(b2.M[1:-1],81) if idx==8 else market
            metadata=json.dumps({"v3_mainnet_product_id":str(b2.PRODUCT[idx]),"v3_mainnet_marketplace_address":market})
            q("insert into public.products(id,type,price,currency,status,delivery_mode,listing_kind,product_metadata,"
              "marketplace_contract_address,marketplace_product_id,nft_item_address,seller_wallet_raw) values"
              f"({pid},'username',1.0000000000000000000,'TON','listed','escrow','fixed_price',{lit(metadata)}::jsonb,"
              f"{lit(stored_market)},{b2.PRODUCT[idx]},{lit(nft)},{lit('0:'+'b'*64)});")
        apply(MIGRATION)
        b2.snapshot=snapshot
        for role in ("anon","authenticated"):
            b2.fail_sql(f"set role {role}; select {SNAP}({b2.P[0]});")
        expect(q(f"select not has_function_privilege('anon','{SNAP}(uuid)','execute') and "
                 f"not has_function_privilege('authenticated','{SNAP}(uuid)','execute') and "
                 f"has_function_privilege('service_role','{SNAP}(uuid)','execute');"),"t","snapshot RPC ACL")
        q(f"update public.products set product_metadata=product_metadata||'{{\"precision_probe\":18446744073709551615}}'::jsonb "
          f"where id={b2.P[0]};")
        snap=snapshot(b2.P[0])
        parsed=json.loads(snap)
        expect(parsed["marketplace_product_id"],str(b2.PRODUCT[0]),"catalog uint64 text")
        expect(parsed["price"],"1","catalog exact normalized price")
        expect(parsed["product_metadata"]["precision_probe"],18446744073709551615,"complete metadata preserves precision")
        q(f"update public.products set product_metadata=product_metadata||'{{\"precision_probe\":18446744073709551614}}'::jsonb where id={b2.P[0]};")
        b2.no_write(b2.args(snap=snap),"opaque metadata snapshot substitution",0)
        b2.no_write(b2.args(snap="{bad"),"malformed snapshot",0)
        # Reuse every previously accepted real two-connection assertion, now
        # against the actual versioned public RPC and catalog migration types.
        b2.run_tests()
        print("PASS W03-B3 actual versioned RPC schema preflight, exact service snapshot, and same atomic contention suite",flush=True)
    finally:
        q(f"drop database {CLONE} with (force);","postgres")
        q(f"drop role if exists {b2.WRITER};","postgres")
        q(f"drop role if exists {b2.READER};","postgres")

if __name__=="__main__":
    main()
