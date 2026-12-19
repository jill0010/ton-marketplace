"""Static candidate workflow guard. This is not a sandbox or an audit of arbitrary PR code."""
from pathlib import Path
import fnmatch
import re
import sys
import yaml

CANDIDATE = "feature/v4-consolidated"
ENTRY = "v4-consolidated-ci.yml"
CALLEES = {
    "frontend": "frontend-build.yml",
    "gram": "gram-payment-functions.yml",
    "manual-payment": "manual-product-payment-safety.yml",
    "payment-concurrency": "manual-payment-concurrency-integration.yml",
    "identity": "wallet-identity-audit.yml",
    "reserve": "reserve-refund-prototype-tests.yml",
    "r6-full": "r5-full-project-offline.yml",
    "r6-identity": "r5-w5-identity-only.yml",
}
REQUIRED = {"boundary", "contracts", "auction-db", "w03-integration", *CALLEES}
PG_DIGEST = "sha256:a14efa697bb582f59212a4f2005ba9429e8d5d1211c0473420c5355b81413006"


def events(doc):
    value = doc.get("on")
    if isinstance(value, str):
        return {value: {}}
    if isinstance(value, list):
        return dict.fromkeys(value, {})
    if isinstance(value, dict):
        return value
    raise ValueError("Unrecognized workflow event syntax")


def branch_admitted(config):
    """Reject potentially matching events even if a paths filter currently prevents a run."""
    if not isinstance(config, dict):
        return True
    if "branches" in config:
        admitted = False
        for pattern in config["branches"]:
            negated = pattern.startswith("!")
            if fnmatch.fnmatchcase(CANDIDATE, pattern.removeprefix("!")):
                admitted = not negated
        return admitted
    if "branches-ignore" in config:
        return not any(fnmatch.fnmatchcase(CANDIDATE, p) for p in config["branches-ignore"])
    return True


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_job_safety(name, doc, raw):
    require(doc.get("permissions") == {"contents": "read"}, f"{name}: permissions not read-only")
    require(not re.search(r"\bsecrets\s*(?:\.|\[)", raw), f"{name}: secret reference")
    require(not re.search(r"(?m)^\s*(?:environment|secrets|continue-on-error):", raw), f"{name}: environment, secret or soft-fail declaration")
    require(not re.search(r"(?im)^\s*(?!#).*\b(?:supabase\s+(?:link|db\s+push|functions\s+deploy)|wrangler\s+deploy|ssh\s|acton\s+script[^\n]*--net\s|--allow-net\b|--broadcast\b)", raw),
            f"{name}: live access/deployment command")
    for job in doc.get("jobs", {}).values():
        require(not ("permissions" in job and job["permissions"] != {"contents": "read"}), f"{name}: job permissions escalation")
        if "uses" in job:
            require(name == ENTRY and job["uses"] in {"./.github/workflows/" + f for f in CALLEES.values()}, f"{name}: unexpected reusable workflow")
        for step in job.get("steps", []):
            if step.get("uses", "").startswith("actions/checkout@"):
                require(step.get("with", {}).get("persist-credentials") == "false", f"{name}: checkout credentials persisted")
        for service in job.get("services", {}).values():
            if service.get("image", "").startswith("postgres"):
                require(service["image"].endswith("@" + PG_DIGEST), f"{name}: PostgreSQL image not pinned")
                require(all(str(port).startswith("127.0.0.1:") for port in service.get("ports", [])), f"{name}: PostgreSQL exposed outside loopback")


def check(root):
    paths = sorted((root / ".github" / "workflows").glob("*.y*ml"))
    docs = {}
    for path in paths:
        raw = path.read_text()
        doc = yaml.load(raw, Loader=yaml.BaseLoader)
        require(isinstance(doc, dict), f"{path.name}: invalid workflow")
        docs[path.name] = (doc, raw)
        ev = events(doc)
        require(not (set(ev) - {"workflow_dispatch", "workflow_call", "push", "pull_request"}),
                f"{path.name}: unaudited automation event")
        if path.name != ENTRY:
            require(not any(event in ev and branch_admitted(ev[event]) for event in ("push", "pull_request")),
                    f"{path.name}: automatic candidate execution outside unified entry")
    entry, raw = docs[ENTRY]
    require(events(entry) == {"pull_request": {"branches": [CANDIDATE]}, "push": {"branches": [CANDIDATE]}},
            "Candidate entry must cover every candidate PR/push, with no dispatch or paths filter")
    check_job_safety(ENTRY, entry, raw)
    jobs = entry["jobs"]
    require(set(jobs) == REQUIRED | {"gate"}, "Candidate jobs changed")
    for job, name in CALLEES.items():
        require(jobs[job].get("uses") == "./.github/workflows/" + name and jobs[job].get("needs") == "boundary",
                f"{job}: reusable workflow or boundary dependency changed")
        require("if" not in jobs[job], f"{job}: conditional check forbidden")
        callee, raw = docs[name]
        require("workflow_call" in events(callee), f"{name}: not reusable")
        check_job_safety(name, callee, raw)
    for name in ("contracts", "auction-db", "w03-integration"):
        require(jobs[name].get("needs") == "boundary" and "if" not in jobs[name], f"{name}: boundary changed")
    integration = jobs["w03-integration"]
    require(integration.get("runs-on") == "ubuntu-24.04" and "env" not in integration
            and "services" not in integration and integration.get("timeout-minutes") == "25",
            "W03 integration must use a fresh hosted runner")
    require(any(step.get("run") == "bash tests/r5-revocation-candidate/w03-native-supabase.sh"
                and "if" not in step for step in integration["steps"]),
            "W03 integration command is required")
    require(any(step.get("run") == "bash tests/r5-revocation-candidate/w03-native-supabase.sh managed"
                and "if" not in step and not step.get("continue-on-error") for step in integration["steps"]),
            "W03 managed integration command is required")
    require(any(step.get("run") == "bash tests/r5-revocation-candidate/w03-native-supabase.sh foundation"
                and "if" not in step and not step.get("continue-on-error") for step in integration["steps"]),
            "W03 staging foundation integration command is required")
    require(set(jobs["gate"].get("needs", [])) == REQUIRED and jobs["gate"].get("if") == "${{ always() }}",
            "Aggregate check must run after all required jobs")
    frontend = docs[CALLEES["frontend"]][1]
    require(frontend.count("docker run -d --network none --pull=never --name") == 4,
            "Frontend disposable PostgreSQL network isolation changed")
    print(f"W02 boundary OK: {len(paths)} workflows inspected; single candidate entry, {len(CALLEES)} approved reusable workflows")


if __name__ == "__main__":
    try:
        check(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1])
    except (ValueError, KeyError, yaml.YAMLError) as exc:
        sys.exit(f"W02 boundary failed: {exc}")
