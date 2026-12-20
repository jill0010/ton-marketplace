#!/usr/bin/env bash
# Operate only on a fresh GitHub-hosted candidate runner. No cloud CLI commands.
set -Eeuo pipefail
umask 077
mode="${1:-legacy}"
[[ "$#" -le 1 && ( "$mode" == legacy || "$mode" == managed || "$mode" == foundation ) ]]
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ "${GITHUB_REPOSITORY:-}" == jill0010/ton-marketplace ]]
[[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]]
if [[ "${GITHUB_EVENT_NAME:-}" == pull_request ]]; then
  [[ "${GITHUB_BASE_REF:-}" == feature/v4-consolidated && "${GITHUB_REF:-}" =~ ^refs/pull/[0-9]+/merge$ ]]
else
  [[ "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/feature/v4-consolidated ]]
fi
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
[[ -d "$RUNNER_TEMP" && "$RUNNER_TEMP" == /* ]]
lab="$(mktemp -d "$RUNNER_TEMP/w03-native.XXXXXXXX")"
network="w03b3int-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}-${mode}"
mkdir -p "$lab/home" "$lab/project/supabase" "$lab/bin"
cli="$lab/bin/supabase"
local_cli() {
  (cd "$lab/project" && env -i HOME="$lab/home" PATH="$PATH" DO_NOT_TRACK=1 CI=true "$cli" "$@")
}
network_created=0
start_attempted=0
cleanup() {
  result=$?
  trap - EXIT
  if (( start_attempted )); then
    if ! local_cli stop --no-backup >"$lab/stop.log" 2>&1; then
      echo "::error::Local fixture stop failed"; result=1
    fi
  fi
  if (( network_created )); then
    if ! docker network rm "$network" >/dev/null; then
      echo "::error::Local fixture network cleanup failed"; result=1
    fi
  fi
  rm -rf -- "$lab"
  exit "$result"
}
trap cleanup EXIT
trap "exit 130" INT
trap "exit 143" TERM
# Pin the CLI executable; no installer executing remote shell code.
curl --fail --silent --show-error --location --retry 3 --max-time 180 \
  https://github.com/supabase/cli/releases/download/v3.7.0/supabase_3.7.0_linux_amd64.tar.gz -o "$lab/cli.tgz"
echo "d2e87eaf79f96dce47c3fbfb116e0e83afdd8d4bc8c5ef83261d4eb074e6b3c1  $lab/cli.tgz" | sha256sum -c -
tar -xzf "$lab/cli.tgz" -C "$lab/bin" supabase
local_cli --version
local_cli start --help >"$lab/start-help"
local_cli stop --help >"$lab/stop-help"
local_cli status --help >"$lab/status-help"
grep -q -- "--network-id" "$lab/start-help"
grep -q -- "--no-backup" "$lab/stop-help"
# Cache repository-locked imports before creating any local credentials.
deno cache --frozen --config="$root/supabase/functions/deno.json" --lock="$root/supabase/functions/deno.lock" "$root/tests/r5-revocation-candidate/w03-native-supabase.test.ts"
deno check --cached-only --frozen --config="$root/supabase/functions/deno.json" --lock="$root/supabase/functions/deno.lock" "$root/tests/r5-revocation-candidate/w03-native-supabase.test.ts"
cat >"$lab/project/supabase/config.toml" <<CONFIG
project_id = "$network"
[api]
enabled = true
port = 54321
schemas = ["public"]
extra_search_path = ["public", "extensions"]
max_rows = 1000
[db]
port = 54322
shadow_port = 54320
major_version = 17
[db.migrations]
enabled = false
[db.seed]
enabled = false
[db.pooler]
enabled = false
[auth]
enabled = true
site_url = "http://127.0.0.1:54331"
enable_signup = true
enable_anonymous_sign_ins = true
jwt_expiry = 3600
[realtime]
enabled = false
[storage]
enabled = false
[studio]
enabled = false
[analytics]
enabled = false
[edge_runtime]
enabled = false
CONFIG
# Fresh network: all Docker port publication must be loopback.
if docker network inspect "$network" >/dev/null 2>&1; then echo "::error::Fixture network already exists"; exit 1; fi
docker network create --driver bridge --opt com.docker.network.bridge.host_binding_ipv4=127.0.0.1 "$network" >/dev/null
network_created=1
start_attempted=1
echo "Starting local native Supabase (no linked project, no credentials from the repository)"
if ! local_cli start --network-id "$network" --exclude realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >"$lab/start.log" 2>&1; then
  echo "::error::Native fixture failed to start; checking only container status (no logs or environment dump)"
  docker ps -a --filter "network=$network" --format "{{.Names}} {{.Status}}"
  python3 - "$lab/start.log" <<\PY
import re, sys
for line in open(sys.argv[1], errors="replace").read().splitlines()[-30:]:
    if re.search(r"error|failed|unknown|invalid|cannot|unable|warning", line, re.I):
        # Never print status tables, credentials, URLs, or JWTs.
        line=re.sub(r"\b(?:https?|postgres(?:ql)?):\S+|eyJ[\w.-]+|sb_(?:secret|publishable)_\S+", "[redacted]", line)
        if not re.search(r"key|password|token|secret|authorization|bearer", line, re.I): print(line[:300])
PY
  exit 1
fi
local_cli status -o json >"$lab/status.json" 2>"$lab/status.err"
# Verify actual port publications and native components; log image identities, never credentials.
python3 - "$network" <<\PY
import json, subprocess, sys
net = json.loads(subprocess.check_output(["docker","network","inspect",sys.argv[1]]))[0]
ids = list(net["Containers"])
assert ids, "No native fixture containers"
seen = set()
for cid in ids:
    c = json.loads(subprocess.check_output(["docker","inspect",cid]))[0]
    name, image = c["Name"], c["Config"]["Image"]
    for bindings in c["NetworkSettings"]["Ports"].values():
        for binding in bindings or []:
            assert binding["HostIp"] in ("127.0.0.1","::1"), "Non-loopback published port"
    print(name, image, c["Image"])
    seen.add(image.split("/")[-1].split(":")[0])
assert {"gotrue","postgrest","kong","postgres"} <= seen, f"Missing native dependencies: {seen}"
PY
# Isolate client environment: status JSON may contain LOCAL generated keys only.
python3 - "$lab/status.json" "$lab/local.env" <<\PY
import json, shlex, sys, urllib.parse
v=json.load(open(sys.argv[1]))
api=urllib.parse.urlsplit(v["API_URL"])
db=urllib.parse.urlsplit(v["DB_URL"])
assert api.scheme=="http" and api.hostname in ("127.0.0.1","localhost") and api.port==54321 and api.path in ("","/") and not api.username and not api.query and not api.fragment
assert db.scheme in ("postgres","postgresql") and db.hostname in ("127.0.0.1","localhost") and db.port==54322 and db.path=="/postgres" and db.username=="postgres" and db.password and not db.query and not db.fragment
env={"W03_LOCAL_API":"http://127.0.0.1:54321","W03_LOCAL_ANON":v["ANON_KEY"],"W03_LOCAL_SERVICE":v["SERVICE_ROLE_KEY"],"PGPASSWORD":urllib.parse.unquote(db.password)}
assert all(isinstance(x,str) and len(x)>0 and "\n" not in x for x in env.values())
assert env["W03_LOCAL_ANON"] != env["W03_LOCAL_SERVICE"]
with open(sys.argv[2],"w") as f:
    for k,val in env.items(): print(k+"="+shlex.quote(val),file=f)
PY
source "$lab/local.env"
export W03_LOCAL_API W03_LOCAL_ANON W03_LOCAL_SERVICE PGPASSWORD
sql() {
  env -i PATH=/usr/bin:/bin PGHOST=127.0.0.1 PGPORT=54322 PGUSER=postgres PGDATABASE=postgres PGPASSWORD="$PGPASSWORD" \
    /usr/bin/psql -X -w -v ON_ERROR_STOP=1 "$@"
}
if [[ "$mode" == foundation ]]; then
  foundation="$root/tests/r5-revocation-candidate"
  python3 "$foundation/w03-staging-foundation.py" verify
  python3 "$foundation/w03-staging-foundation.test.py"
  sql -f "$foundation/w03-staging-foundation-fresh.guard.sql"
  if sql -q -f "$foundation/w03-staging-foundation-base.guard.sql" >"$lab/foundation-missing.log" 2>&1; then
    echo "::error::Missing legacy prerequisites were accepted"; exit 1
  fi
  grep -Fq 'W03_FOUNDATION_BASE_MISSING_OR_DRIFT' "$lab/foundation-missing.log"
  if { printf '%s\n' 'BEGIN; CREATE TABLE public.manual_product_orders(id uuid primary key);'; cat "$foundation/w03-staging-foundation-fresh.guard.sql"; printf '%s\n' 'ROLLBACK;'; } | sql -q -f - >"$lab/foundation-collision.log" 2>&1; then
    echo "::error::Existing app object collision was accepted"; exit 1
  fi
  grep -Fq 'W03_FOUNDATION_COLLISION' "$lab/foundation-collision.log"
  [[ "$(sql -At -c "select to_regclass('public.manual_product_orders') is null")" == t ]]
  sql -f "$foundation/w03-staging-foundation-fresh.guard.sql"
  echo "PASS missing prerequisites and existing-object collision rejected; synthetic collision rolled back"
  sql -f "$foundation/w03-native-supabase-bootstrap.sql"
  sql -f "$foundation/w03-staging-foundation-base.guard.sql"
  python3 "$foundation/w03-staging-foundation.py" local-files >"$lab/foundation-files"
  [[ "$(wc -l <"$lab/foundation-files")" -eq 18 ]]
  while IFS= read -r migration; do
    echo "Applying original local foundation migration $migration"
    sql -q -f "$root/$migration"
  done <"$lab/foundation-files"
  sql -q -f "$foundation/w03-staging-foundation-postcheck.sql"
  echo "PASS 18 original migrations, S09/identity RLS and ACL, service RPCs, relisting uniqueness"
  # Rehearse the independent six-source historical manual-order chain only
  # in this already-guarded disposable foundation. Its manifest remains HOLD
  # for deployment. Never use a hosted snapshot/input in this runner.
  python3 "$foundation/w03-reconciliation.test.py"
  catalog="$foundation/w03-reconciliation-catalog.sql"
  sql -qAt -f "$catalog" >"$lab/reconciliation-before.json"
  python3 "$foundation/w03-reconciliation.py" manual-files >"$lab/manual-files"
  [[ "$(wc -l <"$lab/manual-files")" -eq 6 ]]
  manual_args=()
  while IFS= read -r migration; do
    echo "Rehearsing original local manual-order dependency $migration"
    manual_args+=(-f "$root/$migration")
  done <"$lab/manual-files"
  sql -q -1 "${manual_args[@]}"
  sql -qAt -f "$catalog" >"$lab/reconciliation-after.json"
  # Intentionally introduce only disposable catalog/ACL drift, then roll back.
  { cat <<'PROBE'
BEGIN;
ALTER TABLE public.manual_product_orders DROP COLUMN payment_address;
DROP INDEX public.manual_product_orders_one_active_per_product_idx;
ALTER TABLE public.manual_product_orders DISABLE ROW LEVEL SECURITY;
DROP POLICY "Buyer can read own manual product orders" ON public.manual_product_orders;
GRANT SELECT ON public.manual_product_orders TO anon;
GRANT EXECUTE ON FUNCTION public.confirm_manual_product_payment_verified(uuid,uuid,text,timestamptz) TO anon;
PROBE
    cat "$catalog"; printf '%s\n' 'ROLLBACK;';
  } | sql -qAt -f - >"$lab/reconciliation-mutated.json"
  sql -qAt -f "$catalog" >"$lab/reconciliation-rollback.json"
  python3 "$foundation/w03-reconciliation.py" verify-probe "$lab/reconciliation-before.json" "$lab/reconciliation-after.json" "$lab/reconciliation-mutated.json" "$lab/reconciliation-rollback.json"
  # Print ONLY repository-derived synthetic reference metadata, never any
  # runtime keys, actual rows, hosted snapshot or native Auth table shape.
  python3 - "$foundation/w03-reconciliation.py" "$lab/reconciliation-after.json" <<'REFERENCE'
import importlib.util,json,sys
spec=importlib.util.spec_from_file_location("reconcile",sys.argv[1])
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
reference=module.subset(module.read_json(sys.argv[2]))
print("W03_SYNTHETIC_RECONCILIATION_REFERENCE "+json.dumps(reference,separators=(",",":"),sort_keys=True))
REFERENCE
  echo "PASS 6 held manual-order originals rehearsed locally; hosted deployment remains blocked"
  # Offline compiler and source-derived miniature only: no actual hosted inputs.
  python3 "$foundation/w03-forward-baseline.test.py"
  python3 "$foundation/w03-forward-baseline.test.py" fixture >"$lab/forward-fixture.json"
  python3 "$foundation/w03-forward-baseline.py" render "$lab/forward-fixture.json" >"$lab/forward-fixture.sql"
  { printf '%s\n' "SET w03.forward_lab='isolated-rollback-proof';"; cat "$lab/forward-fixture.sql"; } | sql -q -f -
  [[ "$(sql -At -c "select to_regnamespace('w03_forward_baseline') is null")" == t ]]
  echo "PASS seven-table synthetic quarantine, RLS and ACL, rollback"
  # Catalog filter probes contain fabricated literals only and never print snapshots.
  [[ "$(sql -At -c "select to_regclass('public.premium_pricing') is null")" == t ]]
  { printf '%s\n' "BEGIN; CREATE TABLE public.premium_pricing(dummy text DEFAULT 'synthetic-test-secret-like-value',actor uuid DEFAULT '11111111-1111-4111-8111-111111111111');"; cat "$foundation/w03-forward-catalog.sql"; printf '%s\n' 'ROLLBACK;'; } | sql -qAt -f - >"$lab/forward-catalog.json"
  python3 - "$lab/forward-catalog.json" <<'PYFILTER'
import json,sys
x=json.load(open(sys.argv[1]))
d={r['name']:r for r in x['definitions'] if r['relation']=='premium_pricing' and r['kind']=='default'}
assert d['dummy']['status']=='withheld' and d['dummy']['definition'] is None
assert d['actor']['status']=='redacted' and '11111111-1111-4111-8111-111111111111' not in json.dumps(x)
PYFILTER
  [[ "$(sql -At -c "select to_regclass('public.premium_pricing') is null")" == t ]]
  echo "PASS source-derived catalog literal and administrator identifier redaction probes"
  sql -q -f "$foundation/w03-forward-upgrade.test.sql"
  [[ "$(sql -At -c "select to_regnamespace('w03_forward_upgrade') is null")" == t ]]
  echo "PASS non-destructive synthetic forward upgrade, drift rejection, repeatability, row and ACL preservation, rollback"
  # Only source-derived synthetic catalog/authorization proofs. A real private
  # snapshot must NEVER enter this hosted runner or its outputs.
  python3 "$foundation/w03-private-rehearsal.test.py"
  python3 "$foundation/w03-private-rehearsal.py" reader >"$lab/forward-observed-reader.sql"
  [[ "$(tail -n 1 "$lab/forward-fixture.sql")" == "ROLLBACK;" ]]
  { printf '%s\n' "SET w03.forward_lab='isolated-rollback-proof';"; sed '$d' "$lab/forward-fixture.sql"; cat "$lab/forward-observed-reader.sql"; printf '%s\n' 'ROLLBACK;'; } | sql -qAt -f - >"$lab/forward-observed.json"
  python3 "$foundation/w03-private-rehearsal.py" compare "$lab/forward-fixture.json" "$lab/forward-observed.json"
  [[ "$(sql -At -c "select to_regnamespace('w03_forward_baseline') is null")" == t ]]
  echo "PASS exact synthetic structural catalog comparison and quarantine rollback"
  python3 "$foundation/w03-auth-dependency-rehearsal.py" >"$lab/auth-dependency-lab.sql"
  { printf '%s\n' "SET w03.auth_dependency_lab='isolated-source-only-proof';"; cat "$lab/auth-dependency-lab.sql"; } | sql -q -f -
  [[ "$(sql -At -c "select count(*)=0 from pg_namespace where nspname in ('w03_authlab_public','w03_authlab_private','w03_authlab_auth')")" == t ]]
  echo "PASS source-only authorization, root/employee/revocation/expiry, catalog visibility and Premium trigger guards, rollback"
  # Same pinned definitions; guarded forward replacement and rollback, no hosted SQL.
  python3 "$foundation/w03-staging-authorization-forward.test.py"
  # Offline minimum identity recovery classifier; fixtures only, no native data capture.
  python3 "$foundation/w03-root-identity-recovery-gate.test.py"
  python3 "$foundation/w03-staging-authorization-forward.py" >"$lab/auth-forward-lab.sql"
  { printf '%s\n' "SET w03.auth_dependency_lab='isolated-source-only-proof';"; cat "$lab/auth-forward-lab.sql"; } | sql -q -f -
  [[ "$(sql -At -c "select count(*)=0 from pg_namespace where nspname in ('w03_authlab_public','w03_authlab_private','w03_authlab_auth')")" == t ]]
  echo "PASS four-function forward transaction, mixed/no-op, unknown/missing/ACL/dependency drift, injected failure and rollback"
else
# Do not synthesize or modify native auth.users/auth.sessions definitions, roles or grants.
sql -f "$root/tests/r5-revocation-candidate/w03-native-supabase-bootstrap.sql"
for migration in \
  20261103152324_add_canonical_ton_wallet_identity.sql \
  20261103152830_return_wallet_proof_expiry_in_identity_lookup.sql \
  20261104022332_add_marketplace_v2_listing_metadata.sql \
  20261104055803_add_manual_delivery_product_orders.sql \
  20261104093000_add_product_metadata_for_telegram_gifts.sql \
  20261104130000_add_bulk_listing_fields.sql \
  20261204050000_add_marketplace_v3_mainnet_order_projection.sql \
  20261204120000_add_v3_mainnet_settlement_progress.sql \
  20261206210000_s09_mainnet_purchase_intents.sql \
  20261207030530_persist_verified_ton_wallet_identity.sql; do
  echo "Applying original local migration $migration"
  sql -q -f "$root/supabase/migrations/$migration"
done
fi
# The native restricted postgres installer cannot assume the new least-
# privilege owner in this image. Preserve this deployment finding instead of
# granting it new privileges or weakening either accepted migration.
writer="$root/supabase/migrations/20261220020000_w03_v3_atomic_unsigned_purchase_intent.sql"
reader="$root/supabase/migrations/20261220030000_w03_v3_atomic_order_status_snapshot.sql"
db_container="$(docker ps --filter "network=$network" --filter "name=^/supabase_db_$network$" --format '{{.ID}}')"
[[ "$db_container" =~ ^[0-9a-f]{12,64}$ ]]
admin_sql() {
  docker exec -i "$db_container" psql -X -w -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"
}
[[ "$(admin_sql -At -c "select current_user||':'||rolsuper::text from pg_roles where rolname=current_user")" == supabase_admin:true ]]
if [[ "$mode" == legacy ]]; then
if sql -q -f "$writer" >"$lab/default-installer.log" 2>&1; then
  echo "::error::Default installer compatibility changed; independently review physical privileges"
  exit 1
fi
grep -Fq 'must be able to SET ROLE "w03_v3_buyer_writer"' "$lab/default-installer.log"
[[ "$(sql -At -c "select not exists(select 1 from pg_roles where rolname='w03_v3_buyer_writer') and to_regprocedure('public.w03_v3_catalog_snapshot(uuid)') is null")" == t ]]
echo "PASS observed restricted native postgres installer blocked atomically; cloud deployment remains blocked"
# Only the temporary local image's built-in infrastructure administrator
# installs the unchanged migrations. Never grant privileges to postgres, alter
# native Auth tables/roles, or use this identity in the application API.
admin_sql -f - <"$writer"
admin_sql -f - <"$reader"
# The same local password must authenticate the disposable admin over the
# already verified loopback port (used only for fixture ACL mutation).
[[ "$(env -i PATH=/usr/bin:/bin PGHOST=127.0.0.1 PGPORT=54322 PGUSER=supabase_admin PGDATABASE=postgres PGPASSWORD="$PGPASSWORD" /usr/bin/psql -X -w -qAt -v ON_ERROR_STOP=1 -c "select current_user||':'||rolsuper::text from pg_roles where rolname=current_user")" == supabase_admin:true ]]
else
# Native image privilege differences must be explicit. Only the disposable
# fixture administrator may supply missing column lock permissions, without
# grant options. Never alter the native table definitions, RLS or ownership.
# The restricted installer itself runs all candidate SQL and owns only the
# two narrowly scoped native admission helpers.
if [[ "$(sql -At -c "select has_column_privilege(current_user,'auth.users','id','UPDATE') and has_column_privilege(current_user,'auth.sessions','id','UPDATE')")" != t ]]; then
  admin_sql -c "grant update(id) on auth.users to postgres; grant update(id) on auth.sessions to postgres;"
  echo "Local synthetic fixture initialized column lock permission (no grant option)"
fi
# Baseline native ACL / owner / policy inventory; compare hashes privately.
native_fingerprint() {
  sql -At -c "select md5(jsonb_build_object(
    'schema',(select to_jsonb(n) from pg_namespace n where nspname='auth'),
    'tables',(select jsonb_agg(jsonb_build_array(oid,relowner,relacl,relrowsecurity,relforcerowsecurity) order by oid) from pg_class where oid in ('auth.users'::regclass,'auth.sessions'::regclass)),
    'columns',(select jsonb_agg(jsonb_build_array(attrelid,attnum,attacl) order by attrelid,attnum) from pg_attribute where attrelid in ('auth.users'::regclass,'auth.sessions'::regclass) and attnum>0),
    'policies',(select coalesce(jsonb_agg(to_jsonb(p) order by oid),'[]'::jsonb) from pg_policy p where polrelid in ('auth.users'::regclass,'auth.sessions'::regclass)))::text)"
}
assert_absent() {
  [[ "$(sql -At -c "select not exists(select 1 from pg_roles where rolname in ('w03_v3_buyer_writer','w03_v3_status_reader'))
    and to_regnamespace('w03_managed_auth_private') is null and to_regnamespace('w03_v3_buyer_private') is null
    and to_regprocedure('public.w03_v3_catalog_snapshot(uuid)') is null
    and to_regclass('public.w03_v3_intents_wallet_recent_idx') is null
    and to_regclass('public.w03_v3_status_bound_requester_idx') is null
    and not exists(select 1 from pg_policy where polname like 'w03_buyer_%' or polname like 'w03_status_%')")" == t ]]
}
native_before="$(native_fingerprint)"
assert_absent
# Independent source-derived SELECT-only gate. Do not relax the executable
# migration preflight/ACL checks. Only the isolated runner executes this SQL.
review="$root/tests/r5-revocation-candidate/w03-managed-preflight.py"
python3 "$review" --self-test
python3 "$review" > "$lab/managed-preflight.sql"
sql -qAt -f "$lab/managed-preflight.sql" > "$lab/managed-preflight.json"
python3 "$review" --assert-compatible "$lab/managed-preflight.json"
# Only the expanded disposable stack needs the additional pre-activation proof.
if [[ "$mode" == foundation ]]; then
  python3 "$foundation/w03-managed-render.py" --closed-rollback > "$lab/closed.sql"
  [[ "$(tail -n 1 "$lab/closed.sql")" == 'ROLLBACK;' ]]
  if ! sql -q -f "$lab/closed.sql" >"$lab/closed.log" 2>&1 || grep -q 'WARNING:' "$lab/closed.log"; then
    grep -E 'ERROR:|WARNING:|CONTEXT:' "$lab/closed.log" | tail -n 20 || true
    exit 1
  fi
  assert_absent
  [[ "$(native_fingerprint)" == "$native_before" ]]
  echo "PASS P4 closed rollback: no service RPC access, writer-only raw helper, 14+18 policies"
fi
python3 "$root/tests/r5-revocation-candidate/w03-managed-render.py" > "$lab/managed.sql"
# Prove a failure at the end rolls back *both* roles, all own objects and ACLs.
python3 - "$lab/managed.sql" "$lab/managed-rollback.sql" <<'PYROLLBACK'
from pathlib import Path
import sys
source=Path(sys.argv[1]).read_text()
assert source.endswith("COMMIT;\n")
Path(sys.argv[2]).write_text(source[:-len("COMMIT;\n")]+"DO $$ BEGIN RAISE EXCEPTION 'W03_MANAGED_INTENTIONAL_ROLLBACK'; END $$;\nCOMMIT;\n")
PYROLLBACK
if sql -q -f "$lab/managed-rollback.sql" >"$lab/managed-rollback.log" 2>&1; then
  echo "::error::Intentional rollback probe unexpectedly committed"; exit 1
fi
if ! grep -Fq 'W03_MANAGED_INTENTIONAL_ROLLBACK' "$lab/managed-rollback.log"; then
  # Only render/test-local SQL is executed here; disclose error diagnostics,
  # not local CLI status/credentials, Auth rows or private cloud results.
  grep -E 'ERROR:|WARNING:|CONTEXT:' "$lab/managed-rollback.log" | tail -n 20
  exit 1
fi
assert_absent
[[ "$(native_fingerprint)" == "$native_before" ]]
echo "PASS managed transaction rollback preserved native Auth ACL and removed all candidate objects"
sql -q -f "$lab/managed.sql" >"$lab/managed-install.log" 2>&1 || { grep -E 'ERROR:|WARNING:|CONTEXT:' "$lab/managed-install.log" | tail -n 20; exit 1; }
if grep -q 'WARNING:' "$lab/managed-install.log"; then
  grep 'WARNING:' "$lab/managed-install.log"; exit 1
fi
[[ "$(native_fingerprint)" == "$native_before" ]]
echo "PASS restricted installer, no grant-option escalation, exact helper and business owner ACL; native Auth unchanged"
# The same read-only initial preflight must refuse the installed state, while
# all other prerequisites remain unchanged. Never rerun the installer.
sql -qAt -f "$lab/managed-preflight.sql" > "$lab/managed-present-review.json"
python3 "$review" --assert-collision "$lab/managed-present-review.json"
fi
sql -c "NOTIFY pgrst, 'reload schema';"
# Process has only local credentials and loopback network permission.
test_mode="$mode"
if [[ "$mode" == foundation ]]; then test_mode=managed; fi
env -i HOME="$HOME" PATH="$PATH" DENO_DIR="${DENO_DIR:-$HOME/.cache/deno}" \
  W03_LOCAL_MODE="$test_mode" W03_LOCAL_API="$W03_LOCAL_API" W03_LOCAL_ANON="$W03_LOCAL_ANON" W03_LOCAL_SERVICE="$W03_LOCAL_SERVICE" PGPASSWORD="$PGPASSWORD" \
  deno test --cached-only --frozen --config="$root/supabase/functions/deno.json" --lock="$root/supabase/functions/deno.lock" \
    --no-prompt --allow-env \
    --allow-net=127.0.0.1:54321,127.0.0.1:54331 --allow-run=/usr/bin/psql \
    "$root/tests/r5-revocation-candidate/w03-native-supabase.test.ts"
