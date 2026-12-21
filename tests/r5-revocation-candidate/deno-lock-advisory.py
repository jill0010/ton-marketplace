"""CI advisory lookup only: sends public package names/versions, no project data."""
import json
import re
import urllib.request
from pathlib import Path

packages = set()
jsr = set()
for path in ("deno.lock", "supabase/functions/deno.lock", "supabase/functions/w04-official-product-admin/deno.lock"):
    lock = json.loads(Path(path).read_text())
    assert lock["version"] == "5"
    for name, row in lock.get("jsr", {}).items():
        assert re.fullmatch(r"[a-f0-9]{64}", row["integrity"])
        jsr.add(name)
    for name, row in lock.get("npm", {}).items():
        assert re.fullmatch(r"sha512-[A-Za-z0-9+/]{86}==", row["integrity"])
        # Deno records peer variants after the version (underscore delimiter).
        match = re.fullmatch(r"((?:@[^/]+/)?[^@]+)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:_.*)?", name)
        if not match:
            raise ValueError("Unrecognized npm resolution: " + name)
        packages.add(match.groups())
assert packages, "Empty npm graph"
items = sorted(packages)
findings = []
for i in range(0, len(items), 100):
    batch = items[i:i+100]
    body = {"queries": [{"package":{"ecosystem":"npm","name":name},"version":version} for name,version in batch]}
    req = urllib.request.Request("https://api.osv.dev/v1/querybatch", data=json.dumps(body).encode(), headers={"Content-Type":"application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=30) as response:
        result = json.load(response)["results"]
    assert len(result) == len(batch), "Incomplete advisory response"
    for (name,version), row in zip(batch,result):
        if row.get("next_page_token"):
            raise RuntimeError("Paginated advisory result needs review")
        for advisory in row.get("vulns", []):
            findings.append({"package":name,"version":version,"advisory":advisory["id"]})
print(json.dumps({"npm_versions_queried":len(items),"findings":findings,"jsr_records_not_scanned":sorted(jsr)}, indent=2))
if findings:
    raise SystemExit("Known npm advisory requires review")
# No empty/missing-graph success or silent old-version fallback.
edge = json.loads(Path("supabase/functions/deno.lock").read_text())
graph = edge.get("npm", {})
ton_entries = [(name,row) for name,row in graph.items() if name.startswith("@ton/ton@")]
assert ton_entries, "TON SDK missing from graph"
assert all(any(dep == "zod" or dep.startswith("zod@") for dep in row.get("dependencies", [])) for _,row in ton_entries), "TON validator dependency missing"
zod_versions = {version for name,version in packages if name == "zod"}
assert zod_versions == {"4.6.6"}, "Expected only explicitly patched Zod 4.6.6: " + str(sorted(zod_versions))
print("PASS exact Zod remediation graph and advisory scan")
