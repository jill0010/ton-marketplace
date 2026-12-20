"""Source-only P2 plan verifier. No connection, no SQL rendering, no cloud authorization."""
from collections import Counter
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = "tests/r5-revocation-candidate/w03-staging-foundation-plan.json"
MANIFEST_SHA256 = "2904efebd1d43cbd0c4456a806115126c1df4e2a6132b5fe439e5dda7f326d3f"
GROUPS = {
    "identity": (3, "local", "P2b", "RECONCILE_FORWARD"),
    "catalog": (6, "local", "P2b", "RECONCILE_FORWARD"),
    "v3-projection": (3, "local", "P2d", "RECONCILE_FORWARD"),
    "s09-history": (6, "local", "P2d", "RECONCILE_FORWARD"),
    "manual-order": (6, "hold", "P2c", "PRESERVE_RECONCILE_HELD"),
    "premium": (10, "hold", "P2c", "DEPENDENCY_REVIEW_HELD"),
    "w03": (2, "managed-alternative", "P4", "EXCLUSIVE_MANAGED_HOLD"),
    "allowlist": (2, "hold", "outside", "INDEPENDENT_HOLD"),
    "v2-ledger": (3, "hold", "outside", "INDEPENDENT_HOLD"),
    "wallet-settings": (1, "hold", "outside", "INDEPENDENT_HOLD"),
    "fragment": (2, "hold", "outside", "INDEPENDENT_HOLD"),
    "catalog-source": (2, "hold", "outside", "INDEPENDENT_HOLD"),
    "v3-testnet": (1, "hold", "outside", "INDEPENDENT_HOLD"),
}
# Exact catalog fields must be independently reviewed, not learned from a target.
FIELDS = frozenset(("shape", "owner", "acl", "effective_acl", "rls", "policies",
                    "constraints", "indexes", "triggers", "dependencies"))
GATES = frozenset(("isolated_target_binding", "fresh_restore_evidence",
                   "independent_expected_catalog", "complete_dependency_inventory",
                   "ledger_provenance_review", "root_binding_review",
                   "native_auth_unchanged", "restricted_installer_review",
                   "closed_change_window", "prior_acceptance_preserved"))

def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def source_matrix(root=ROOT):
    root = Path(root)
    raw = (root / MANIFEST).read_bytes()
    require(hashlib.sha256(raw).hexdigest() == MANIFEST_SHA256, "frozen manifest drift")
    plan = json.loads(raw)
    rows = plan["records"]
    require(len(rows) == 47, "47 migration inventory required")
    paths = {r["path"] for r in rows}
    actual = {p.relative_to(root).as_posix() for p in (root / "supabase/migrations").iterdir()
              if p.is_file() and p.suffix == ".sql"}
    require(paths == actual and len(paths) == 47, "migration inventory drift")
    seen = set()
    for r in rows:
        version, group = r["version"], r["group"]
        require(version not in seen and set(r["depends_on"]) <= seen, "dependency order drift")
        require(set(r["external"]) <= set(plan["external_prerequisites"]), "external dependency drift")
        require(r["disposition"] == GROUPS[group][1], "disposition drift")
        data = (root / r["path"]).read_bytes()
        blob = b"blob " + str(len(data)).encode() + b"\0" + data
        require(hashlib.sha256(data).hexdigest() == r["sha256"] and
                hashlib.sha1(blob).hexdigest() == r["git_blob"], "migration byte drift")
        seen.add(version)
    require(Counter(r["group"] for r in rows) ==
            {g: v[0] for g, v in GROUPS.items()}, "group count drift")
    return [dict(r, stage=GROUPS[r["group"]][2], decision=GROUPS[r["group"]][3],
                 hosted="HOLD") for r in rows]

def indexed(rows):
    result = {}
    for r in rows:
        require(isinstance(r, dict) and set(r) == {"object", "catalog"}, "invalid evidence shape")
        name, value = r["object"], r["catalog"]
        require(isinstance(name, str) and name and name not in result, "duplicate or invalid object")
        if value is not None:
            require(isinstance(value, dict) and set(value) == FIELDS and
                    all(isinstance(v, str) and v.strip() for v in value.values()),
                    "incomplete object evidence")
        result[name] = value
    return result

def local_review(expected, observed, gates, ledger):
    """Classify independently normalized synthetic inventories; cannot certify hosted state.

    Every scoped object must be explicitly observed, including proven absence (None).
    Ledger entries must be individually reconciled; matching version alone never qualifies.
    This is a plan, never an installer or release approval.
    """
    e, o = indexed(expected), indexed(observed)
    require(e and set(e) == set(o) and all(v is not None for v in e.values()),
            "incomplete or unknown inventory")
    if set(gates) != GATES or any(gates[k] is not True for k in GATES):
        return {"decision": "HOLD", "actions": {}, "hosted": "HOLD"}
    seen = set()
    for item in ledger:
        require(isinstance(item, dict) and set(item) == {"version", "review"},
                "invalid ledger evidence")
        v = item["version"]
        require(isinstance(v, str) and v and v not in seen, "duplicate ledger entry")
        seen.add(v)
        if item["review"] != "INDEPENDENTLY_RECONCILED":
            return {"decision": "HOLD", "actions": {}, "hosted": "HOLD"}
    # Empty observed history is not automatically a reviewed history inventory.
    if not seen:
        return {"decision": "HOLD", "actions": {}, "hosted": "HOLD"}
    if any(o[k] is not None and o[k] != e[k] for k in e):
        return {"decision": "HOLD", "actions": {}, "hosted": "HOLD"}
    return {"decision": "LOCAL_PLAN_ONLY", "hosted": "HOLD",
            "actions": {k: "CREATE_CANDIDATE" if o[k] is None else "PRESERVE"
                        for k in sorted(e)}}

if __name__ == "__main__":
    matrix = source_matrix()
    print(json.dumps(matrix, indent=2, ensure_ascii=False))
