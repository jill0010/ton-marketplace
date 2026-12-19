#!/usr/bin/env python3
"""Review the immutable W03/S09 local foundation order. No DB/network access.

The manifest is source inventory, never the Supabase migration ledger and not
a hosted install plan. Only `local-files` is consumed by the guarded CI runner.
"""
from pathlib import Path
import hashlib
import json
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
PLAN = Path(__file__).with_name("w03-staging-foundation-plan.json")
MIGRATION_DIR = "supabase/migrations"
SOURCE_COUNT = 47
LOCAL_COUNT = 18
ALTERNATIVE = ["20261220020000", "20261220030000"]
EXPECTED_LOCAL = [
    "20261103152324", "20261103152830", "20261104022332", "20261104023300",
    "20261104055803", "20261104093000", "20261104130000", "20261204050000",
    "20261204120000", "20261205150000", "20261206190000", "20261206193000",
    "20261206203000", "20261206210000", "20261206220000", "20261207001000",
    "20261207004000", "20261207030530",
]

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def verify(plan, root=ROOT):
    require(plan["format"] == 1 and plan["base_commit"] ==
            "186f53bf854f2e0e678f78dbd923a3bf9788ab91", "Unexpected frozen base")
    require(plan["local_bootstrap"] == "tests/r5-revocation-candidate/w03-native-supabase-bootstrap.sql"
            and plan["managed_renderer"] == "tests/r5-revocation-candidate/w03-managed-render.py",
            "Local fixture/managed renderer changed")
    records = plan["records"]
    require(len(records) == SOURCE_COUNT, "Unexpected migration count")
    versions = [r["version"] for r in records]
    require(versions == sorted(set(versions)), "Version collision or order drift")
    require(all(re.fullmatch(r"[0-9]{14}", v) for v in versions), "Invalid migration ID")
    expected = {r["path"] for r in records}
    actual = {str(p.relative_to(root)) for p in (root / MIGRATION_DIR).glob("*.sql")}
    require(len(expected) == SOURCE_COUNT and actual == expected, "Migration path inventory drift")
    externals = plan["external_prerequisites"]
    require(externals["legacy-products"]["status"] == "synthetic_only" and
            externals["legacy-proof"]["status"] == "synthetic_only" and
            all(externals[x]["status"] == "blocked"
                for x in ("legacy-premium", "legacy-premium-admin", "premium-operations")),
            "Unverified external prerequisites may not be released")
    prior = {}
    selected = []
    alternatives = []
    for record in records:
        v, path, disposition = record["version"], record["path"], record["disposition"]
        require(re.fullmatch(r"supabase/migrations/"+v+r"_[a-z0-9_]+\.sql", path),
                "Invalid original source path")
        require(disposition in {"local", "hold", "managed-alternative"}, "Invalid disposition")
        p = root / path
        require(p.is_file() and not p.is_symlink(), "Non-regular original migration")
        data = p.read_bytes()
        blob = hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest()
        require(blob == record["git_blob"] and hashlib.sha256(data).hexdigest() == record["sha256"],
                "Frozen migration byte drift: "+v)
        deps = record["depends_on"]
        require(len(set(deps)) == len(deps) and all(d in prior for d in deps),
                "Nonpreceding or repeated dependency: "+v)
        require(all(x in externals for x in record["external"]), "Unknown external prerequisite")
        if disposition == "local":
            require(all(prior[d]["disposition"] == "local" for d in deps),
                    "Local migration depends on a held/alternative migration")
            require(all(externals[x]["status"] in {"synthetic_only", "local_native_verified"}
                        for x in record["external"]), "Blocked external dependency admitted")
            selected.append(v)
        elif disposition == "managed-alternative":
            alternatives.append(v)
        prior[v] = record
    require(selected == EXPECTED_LOCAL and len(selected) == LOCAL_COUNT, "Local allowlist changed")
    require(alternatives == ALTERNATIVE, "Managed pair changed or mixed with original path")
    for v in alternatives:
        require(all(prior[d]["disposition"] in {"local","managed-alternative"}
                    for d in prior[v]["depends_on"]), "Managed alternative missing a local predecessor")
    return [r["path"] for r in records if r["disposition"] == "local"]

def compare_ledger(plan, observed):
    """Read-only offline classification of version/name metadata supplied by operator.

    Never equate a matched version with installed bytes, physical schema, or
    approved ledger. No operation, credentials, internal cloud objects or
    migration repair script emitted. Caller keeps real results private.
    """
    require(isinstance(observed, list), "Expected a metadata array")
    source = {r["version"]: Path(r["path"]).stem[15:] for r in plan["records"]}
    seen = {}
    for row in observed:
        require(isinstance(row, dict) and set(row).issuperset({"version","name"}), "Missing ledger metadata")
        v,n = row["version"],row["name"]
        require(isinstance(v,str) and re.fullmatch(r"[0-9]{14}",v) and isinstance(n,str), "Invalid ledger row")
        require(v not in seen,"Duplicate observed version")
        seen[v]=n
    return {
        "matching_version_and_name":sum(v in source and source[v]==n for v,n in seen.items()),
        "same_version_different_name":sum(v in source and source[v]!=n for v,n in seen.items()),
        "external_versions":sum(v not in source for v in seen),
        "source_versions_absent":sum(v not in seen for v in source),
        "decision":"BLOCKED_PHYSICAL_AND_LEDGER_REVIEW_REQUIRED",
    }

def main():
    plan=json.loads(PLAN.read_text())
    selected=verify(plan)
    if sys.argv[1:] == ["local-files"]:
        print("\n".join(selected))
    elif sys.argv[1:] == ["verify"]:
        print("PASS frozen foundation inventory: 47 sources, 18 isolated originals, 2 managed-alternative sources, 27 held")
    elif len(sys.argv)==3 and sys.argv[1]=="compare-ledger":
        print(json.dumps(compare_ledger(plan,json.loads(Path(sys.argv[2]).read_text())),sort_keys=True))
    else:
        raise SystemExit("Use verify, local-files, or compare-ledger <local metadata JSON>; no database operations")

if __name__=="__main__":
    main()
