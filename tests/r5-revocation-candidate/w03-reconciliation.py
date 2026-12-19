#!/usr/bin/env python3
"""Offline catalog/ledger reconciliation. No DB drivers, network, DDL or repair output.

A structurally equal snapshot is NOT proof of historical DDL, data correctness,
function body equivalence, ownership graph or permission to deploy.
Hosted snapshots and the detailed comparison stay with the operator.
"""
import importlib.util
import json
import re
import sys
from pathlib import Path

path = Path(__file__).with_name("w03-staging-foundation.py")
spec = importlib.util.spec_from_file_location("foundation", path)
foundation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(foundation)
BLOCKED = "BLOCKED_PROVENANCE_PHYSICAL_LEDGER_AND_APPROVAL_REQUIRED"
MANUAL = (
    "20261105152707", "20261105152737", "20261105153253",
    "20261105153317", "20261109010000", "20261109020000",
)
LEGACY = frozenset("public."+n for n in (
    "products", "ton_proof_challenges", "premium_orders", "premium_payments",
    "premium_pricing", "premium_order_logs", "premium_delivery_logs",
))
MANUAL_REL = frozenset(("public.manual_product_orders", "public.manual_product_order_logs"))
MANUAL_RPC = frozenset("public."+n for n in (
    "admin_complete_manual_product_delivery", "expire_unpaid_manual_product_orders",
    "confirm_manual_product_payment_verified",
))
TARGETS = LEGACY | MANUAL_REL | frozenset((
    "auth.users","auth.sessions","private.wallet_identities","private.wallet_identity_sessions",
    "public.marketplace_v3_mainnet_orders","public.marketplace_v3_mainnet_receipts",
    "public.marketplace_v3_mainnet_settlement_progress","public.mainnet_s09_settlement_attempts",
    "public.mainnet_s09_wallet_submission_gate","public.marketplace_v3_mainnet_payment_proof_bindings",
    "public.marketplace_v3_mainnet_purchase_intents",
))
FUNCTIONS = MANUAL_RPC | frozenset("public."+n for n in (
    "is_premium_admin","bind_verified_ton_wallet_identity","get_current_ton_wallet_identity",
    "mainnet_s09_claim_wallet_submission","mainnet_s09_finalize_verified_payment",
    "mainnet_s09_bind_chain_order_intent","mainnet_s09_replace_expired_preparation",
    "mainnet_s09_finalize_verified_completed_order","w03_v3_catalog_snapshot",
    "w03_v3_prepare_unsigned","w03_v3_order_status_snapshot",
))
ROLES = {"anon","authenticated","service_role"}
ACCESS = {"select","insert","update","delete","truncate","references","trigger",
          "column_select","column_insert","column_update","column_references","schema_usage"}
DETAIL = {
    "columns": {"name","type","not_null","identity","generated","default_digest","acl_digest"},
    "constraints": {"name","type","validated","digest"},
    "indexes": {"name","valid","unique","ready","digest"},
    "policies": {"name","command","permissive","roles_digest","using_digest","check_digest"},
    "triggers": {"name","enabled","digest"},
}
RELATION_KEYS = {"kind","rls","force_rls","owner","access"} | set(DETAIL)
FUNC_KEYS = {"returns","owner","security_definer","volatility","execute"}
DIGEST = re.compile(r"[a-f0-9]{32}")
IDENT = re.compile(r"[a-z_][a-z_0-9]*\.[a-z_][a-z_0-9]*\(.*\)",re.S)

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def unique_pairs(pairs):
    result = {}
    for k, v in pairs:
        require(k not in result, "Duplicate JSON key")
        result[k] = v
    return result

def read_json(file):
    return json.loads(Path(file).read_text(),object_pairs_hook=unique_pairs)

def bool_map(value, keys):
    return isinstance(value,dict) and set(value)==keys and all(type(v) is bool for v in value.values())

def validate(snapshot):
    require(isinstance(snapshot,dict) and set(snapshot)=={"format","relations","functions","unexpected_relation_kinds"}
            and type(snapshot["format"]) is int and snapshot["format"]==1, "Invalid catalog envelope")
    for key in ("relations","functions","unexpected_relation_kinds"):
        require(isinstance(snapshot[key],dict), "Invalid catalog map")
    rels, funcs, kinds = (snapshot[k] for k in ("relations","functions","unexpected_relation_kinds"))
    require(set(rels)|set(kinds)<=TARGETS and not set(rels)&set(kinds), "Out-of-scope or duplicate relation")
    require(all(isinstance(x,str) and x not in ("r","p","v","m","f") and len(x)==1 for x in kinds.values()),
            "Invalid unexpected relation kind")
    for rel in rels.values():
        require(isinstance(rel,dict) and set(rel)==RELATION_KEYS and rel["kind"] in ("r","p","v","m","f"),
                "Incomplete relation metadata")
        require(type(rel["rls"]) is bool and type(rel["force_rls"]) is bool and isinstance(rel["owner"],str),
                "Invalid relation metadata")
        require(isinstance(rel["access"],dict) and set(rel["access"])==ROLES and
                all(bool_map(x,ACCESS) for x in rel["access"].values()),"Incomplete effective access")
        for key, shape in DETAIL.items():
            rows=rel[key]
            require(isinstance(rows,list),"Invalid detail array")
            names=set()
            for row in rows:
                require(isinstance(row,dict) and set(row)==shape and isinstance(row["name"],str)
                        and row["name"] not in names, "Duplicate or incomplete catalog field")
                names.add(row["name"])
                for field, value in row.items():
                    if field=="digest" or field.endswith("_digest"):
                        nullable=field in {"default_digest","using_digest","check_digest"}
                        require((nullable and value is None) or (isinstance(value,str) and DIGEST.fullmatch(value)),
                                "Invalid expression fingerprint")
                    elif field in {"not_null","validated","valid","unique","ready","permissive"}:
                        require(type(value) is bool, "Invalid boolean catalog field")
                    else:
                        require(isinstance(value,str), "Invalid catalog string")
    for name, f in funcs.items():
        require(IDENT.fullmatch(name) and name.split("(",1)[0] in FUNCTIONS
                and isinstance(f,dict) and set(f)==FUNC_KEYS, "Out-of-scope or incomplete function")
        require(all(isinstance(f[x],str) for x in ("owner","returns","volatility"))
                and type(f["security_definer"]) is bool and bool_map(f["execute"],ROLES),
                "Invalid function metadata")
    return snapshot

def compare(reference, observed):
    validate(reference)
    validate(observed)
    result={"decision":BLOCKED,"relations":{},"functions":{},
            "unexpected_relation_kinds":sorted(observed["unexpected_relation_kinds"]),
            "limitations":["metadata only", "not historical base", "function bodies not collected",
                           "no row reconciliation or role-membership proof", "no deployment authorization"]}
    for group in ("relations","functions"):
        left,right=reference[group],observed[group]
        report=result[group]
        report["missing"]=sorted(set(left)-set(right))
        report["extra"]=sorted(set(right)-set(left))
        report["equal_metadata"]=[]
        report["drift"]={}
        for name in sorted(set(left)&set(right)):
            l,r=left[name],right[name]
            if l==r:
                report["equal_metadata"].append(name)
            else:
                change={"fields":sorted(k for k in l if l[k]!=r[k])}
                for k in DETAIL.keys() & l.keys():
                    a,b={x["name"]:x for x in l[k]},{x["name"]:x for x in r[k]}
                    if a!=b:
                        change[k]={"missing":sorted(a.keys()-b.keys()),"extra":sorted(b.keys()-a.keys()),
                                   "changed":sorted(n for n in a.keys()&b.keys() if a[n]!=b[n])}
                    elif l[k]!=r[k]:
                        change[k]={"order_changed":True}
                report["drift"][name]=change
    result["legacy_required_missing"]=sorted(LEGACY-set(observed["relations"]))
    return result

def manual_files(plan):
    foundation.verify(plan)
    records={x["version"]:x for x in plan["records"]}
    available={v for v,x in records.items() if x["disposition"]=="local"}
    chosen=[]
    for v in MANUAL:
        r=records[v]
        require(r["disposition"]=="hold" and r["group"]=="manual-order",
                "Manual rehearsal is not a deployment release")
        require(set(r["depends_on"])<=available,"Rehearsal predecessor absent")
        require(all(plan["external_prerequisites"][x]["status"] in {"local_native_verified","synthetic_only"}
                    for x in r["external"]),"Unreviewed rehearsal dependency")
        available.add(v)
        chosen.append(r["path"])
    return chosen

def subset(snapshot):
    """Extract source-defined local reference scope, never used to export hosted data."""
    validate(snapshot)
    keys=MANUAL_REL|LEGACY
    return {"format":1,"relations":{k:v for k,v in snapshot["relations"].items() if k in keys},
            "functions":{k:v for k,v in snapshot["functions"].items() if k.split("(",1)[0] in MANUAL_RPC},
            "unexpected_relation_kinds":{k:v for k,v in snapshot["unexpected_relation_kinds"].items() if k in keys}}

def verify_probe(before, after, mutated, rolled_back):
    for x in (before,after,mutated,rolled_back): validate(x)
    change=compare(after,before)
    require("public.manual_product_order_logs" in change["relations"]["missing"],
            "Historical manual-order log dependency did not appear")
    orders="public.manual_product_orders"
    require({"columns","constraints","indexes","policies"}<=set(change["relations"]["drift"][orders]["fields"]),
            "Historical manual-order chain shape did not expand")
    require(MANUAL_RPC=={k.split("(",1)[0] for k in after["functions"]} & MANUAL_RPC,
            "Missing historical manual RPC signature")
    for k,v in after["functions"].items():
        if k.split("(",1)[0] in MANUAL_RPC:
            require(v["execute"]=={"anon":False,"authenticated":False,"service_role":True}
                    and not v["security_definer"],"Manual RPC ACL not service-only invoker")
    report=compare(after,mutated)
    drift=report["relations"]["drift"][orders]
    require({"rls","access","columns","indexes","policies"}<=set(drift["fields"]),
            "Partial/privilege/constraint probe drift not rejected")
    require("payment_address" in drift["columns"]["missing"],"Missing-column drift not detected")
    require(any(k.startswith("public.confirm_manual_product_payment_verified(")
                and "execute" in v["fields"] for k,v in report["functions"]["drift"].items()),
            "Function EXECUTE drift not detected")
    require(after==rolled_back,"Catalog rollback did not restore the reference")
    require(compare(after,rolled_back)["decision"]==BLOCKED,"Equal metadata incorrectly authorized deployment")

def main():
    args=sys.argv[1:]
    plan=read_json(foundation.PLAN)
    if args==["manual-files"]:
        print("\n".join(manual_files(plan)))
    elif len(args)==5 and args[0]=="verify-probe":
        verify_probe(*(read_json(x) for x in args[1:]))
        print("PASS catalog reconciliation detects physical/ACL/function drift; rollback exact; no deployment authorization")
    elif len(args) in (3,4) and args[0]=="compare":
        report=compare(read_json(args[1]),read_json(args[2]))
        if len(args)==4:
            report["ledger"]=foundation.compare_ledger(plan,read_json(args[3]))
        print(json.dumps(report,sort_keys=True))
    else:
        raise SystemExit("Use manual-files, verify-probe <before> <after> <mutated> <rollback>, or compare <reference> <observed> [version/name ledger]. Offline only.")

if __name__=="__main__":
    main()
