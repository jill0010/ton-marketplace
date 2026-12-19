#!/usr/bin/env python3
"""Offline, operator-private comparison of a rollback-only quarantine rehearsal.

No hosted connections, no application rows, no deploy/repair path. A match is
physical structural proof only; policies, triggers and actual auth are withheld.
"""
import importlib.util
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("forward_baseline", HERE / "w03-forward-baseline.py")
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
KINDS = {"default", "constraint", "index"}
DECISION = "STRUCTURAL_QUARANTINE_MATCH_AUTHORIZATION_STILL_BLOCKED"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def observed_reader():
    source = (HERE / "w03-forward-catalog.sql").read_text()
    require(source.count("n.nspname='public'") == 2, "catalog reader scope changed")
    # Only within the local quarantine. Never query a hosted endpoint.
    return source.replace("n.nspname='public'", "n.nspname='w03_forward_baseline'")


def normalize_definition(value):
    if value is None:
        return None
    # pg_get_constraintdef may show an unqualified public FK or qualify its
    # quarantine counterpart. Other schema dependencies (auth.users) stay exact.
    return re.sub(r'(?<![A-Za-z0-9_])(?:public|w03_forward_baseline)\.', '', value)


def canonical(snapshot, observed=False):
    require(set(snapshot) == {"format", "relations", "definitions", "predicate"}
            and snapshot["format"] == 1, "invalid snapshot envelope")
    require(set(snapshot["relations"]) == base.TABLES, "missing or extra relation")
    for rel in snapshot["relations"].values():
        require(rel["kind"] == "r" and rel["rls"] is True, "relation or RLS drift")
        if observed:
            require(rel["force_rls"] is True, "quarantine FORCE RLS drift")
    if observed:
        require(snapshot["predicate"] == [], "quarantine predicate must not exist")
    else:
        # Strict compiler must be capable of rendering the approved input.
        base.render(snapshot)
    records = {}
    for record in snapshot["definitions"]:
        require(set(record) == {"relation","kind","name","meta","status","digest","definition"},
                "invalid definition envelope")
        if record["kind"] not in KINDS:
            require(not observed, "unexpected policy or trigger in quarantine")
            continue
        require(record["relation"] in base.TABLES, "definition outside scope")
        key = record["relation"], record["kind"], record["name"]
        require(key not in records, "duplicate definition")
        definition = record["definition"]
        if definition is None:
            require(record["kind"] == "default" and record["status"] == "absent"
                    and record["digest"] is None, "missing or invalid definition")
        else:
            require(record["status"] == "safe" and base.md5(definition) == record["digest"],
                    "invalid or withheld definition digest")
        meta = dict(record["meta"])
        records[key] = {"definition": normalize_definition(definition), "meta": meta}
    # Visible column order MUST match; attnum gaps left by old dropped columns
    # are not reconstructed in a fresh schema. All other metadata stays exact.
    for table in base.TABLES:
        cols = [(k, v) for k, v in records.items() if k[:2] == (table,"default")]
        require(cols and len({v["meta"]["ordinal"] for _,v in cols}) == len(cols),
                "duplicate or missing column ordinal")
        for i, (_, v) in enumerate(sorted(cols, key=lambda pair: pair[1]["meta"]["ordinal"]), 1):
            v["meta"]["ordinal"] = i
    return records


def compare(expected, observed):
    left, right = canonical(expected), canonical(observed, observed=True)
    require(left.keys() == right.keys(), "missing or extra structural record")
    require(all(left[k] == right[k] for k in left), "structural definition or metadata drift")
    return {"decision": DECISION, "tables": len(base.TABLES),
            "structural_records": len(left), "excludes": ["actual_policies", "triggers",
            "grants", "custom_functions", "native_auth_semantics", "business_rows"]}


def main():
    args = sys.argv[1:]
    if args == ["reader"]:
        print(observed_reader(), end="")
    elif len(args) == 3 and args[0] == "compare":
        # Output only a compact decision, never the actual structure.
        print(json.dumps(compare(base.load(args[1]), base.load(args[2])), sort_keys=True))
    else:
        raise ValueError("use reader or compare <private expected JSON> <local observed JSON>")


if __name__ == "__main__":
    main()
