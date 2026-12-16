#!/usr/bin/env bash
# Only for disposable local CI cluster, not Supabase.
set -euo pipefail
[[ "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true && "${1:-}" == v4_data_ci ]] || exit 2
psql_ci(){ sudo -u postgres psql -X -qAt -v ON_ERROR_STOP=1 -d v4_data_ci "$@"; }
tmp="$(mktemp -d)"
a= b=
trap 'if [[ -n "$a" ]]; then kill "$a" 2>/dev/null || true; fi; if [[ -n "$b" ]]; then kill "$b" 2>/dev/null || true; fi; rm -rf "$tmp"' EXIT
psql_ci <<'SQL'
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title)
values('-100999003103','999003103','p31registry_race','P3 registry race');
SQL
psql_ci >"$tmp/a" <<'SQL' &
set application_name='p31_registry_a';
begin;
set local role service_role;
set local statement_timeout='20s';
select public.v4_offchain_register_admission_candidate('-100999003103',-3,repeat('1',64),'0:'||repeat('2',64),repeat('3',64),repeat('4',64))->>'status';
select pg_sleep(6);
commit;
SQL
a=$!
# Wait until the first transaction really holds the unique key.
ready=0
for i in {1..40}; do
 if [[ "$(psql_ci -c "select count(*) from pg_stat_activity where application_name='p31_registry_a' and wait_event='PgSleep'")" == 1 ]]; then ready=1; break; fi
 sleep 0.1
done
test "$ready" = 1
psql_ci >"$tmp/b" <<'SQL' &
set application_name='p31_registry_b';
begin;
set local role service_role;
set local statement_timeout='20s';
select public.v4_offchain_register_admission_candidate('-100999003103',-3,repeat('5',64),'0:'||repeat('6',64),repeat('3',64),repeat('4',64))->>'status';
commit;
SQL
b=$!
blocked=0
for i in {1..40}; do
 if [[ "$(psql_ci -c "select count(*) from pg_stat_activity where application_name='p31_registry_b' and wait_event_type='Lock'")" == 1 ]]; then blocked=1; break; fi
 sleep 0.1
done
test "$blocked" = 1
wait "$a"; a=
wait "$b"; b=
grep -Fxq registered "$tmp/a"
grep -Fxq conflict "$tmp/b"
test "$(psql_ci -c "select count(*) from public.v4_offchain_admission_registry where chat_id='-100999003103' and asset_commitment=repeat('1',64)")" = 1
echo "P3.1 concurrent conflicting registrations serialized; only one immutable candidate recorded"
