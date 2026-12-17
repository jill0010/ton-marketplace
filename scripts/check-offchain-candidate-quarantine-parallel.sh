#!/usr/bin/env bash
# Existing disposable CI fixture, after cancellation race and operator profile.
set -euo pipefail
db="${1:?disposable container required}"
[[ "$db" == channel-admin-ci-* && "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true ]] || exit 2
psql_ci(){ docker exec -i "$db" psql -h 127.0.0.1 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
# Capture original chain IDs before any worker runs.
psql_ci <<'SQL' >"$tmp/targets"
set role v4_offchain_candidate_operator;
select attempt_id::text||' '||chain_event_id::text from public.v4_offchain_order_candidates where chat_id like '-100880000000%' order by chat_id;
SQL
test "$(wc -l <"$tmp/targets")" = 12
# Separate sessions race using the same original CAS for each attempt.
worker(){
 psql_ci -v attempt="$1" -v chain="$2" <<'SQL'
begin;
set local role v4_offchain_candidate_operator;
set local statement_timeout='60s';
select coalesce(public.v4_offchain_reconcile_order_candidate(:'attempt'::uuid,:'chain'::bigint,true)->>'state','stale');
commit;
SQL
}
pids=();i=0
while read -r attempt chain;do
 for duplicate in 1 2;do
  worker "$attempt" "$chain" >"$tmp/result-$i" & pids+=("$!");i=$((i+1))
 done
done <"$tmp/targets"
rc=0;for p in "${pids[@]}";do wait "$p" || rc=1;done;test "$rc" = 0
test "$(cat "$tmp"/result-* | grep -cx quarantined)" = 12
test "$(cat "$tmp"/result-* | grep -cx stale)" = 12
psql_ci <<'SQL'
begin;
set local role v4_offchain_candidate_operator;
do $fn$
declare o public.v4_offchain_order_candidates%rowtype; c jsonb; v jsonb; total int:=0;
begin
 for o in select * from public.v4_offchain_order_candidates where chat_id like '-100880000000%' loop
  total:=total+1;
  c:=public.v4_offchain_read_chain_review(o.attempt_id);
  v:=public.v4_offchain_recover_order_candidate(o.attempt_id);
  if c->>'status' is distinct from 'quarantined' or v->>'state' is distinct from 'quarantined' or v->'paymentConfirmed' is distinct from 'false'::jsonb or v->'realOrderCreated' is distinct from 'false'::jsonb then raise exception 'Quarantine projection mismatch';end if;
  if (select count(*) from public.v4_offchain_chain_review_events where attempt_id=o.attempt_id and status='quarantined')<>1
   or (select count(*) from public.v4_offchain_order_candidate_events where candidate_id=o.candidate_id and state='quarantined')<>1
   or (select count(*) from public.v4_offchain_chain_hash_claims where attempt_id=o.attempt_id)<>3 then raise exception 'Duplicate quarantine or lost claims';end if;
  if public.v4_offchain_create_order_candidate(o.attempt_id,o.chain_event_id,o.initial_archive_hash) is not null then raise exception 'Quarantined order recreated';end if;
  if public.v4_offchain_prepare_candidate_notice(o.candidate_id,(v->>'eventId')::bigint,(c->>'eventId')::bigint,o.initial_archive_hash) is not null then raise exception 'Quarantined notice prepared';end if;
  if public.v4_offchain_reconcile_order_candidate(o.attempt_id,(c->>'eventId')::bigint,false)->>'eventId' is distinct from v->>'eventId' then raise exception 'Quarantine recovery changed event';end if;
 end loop;
 if total<>12 or exists(select 1 from public.v4_offchain_order_candidates where payment_confirmed or real_order_created or not fixture_only) then raise exception 'Final candidate invariant';end if;
end $fn$;
commit;
SQL
echo "P3.7 final: 24 concurrent reconciliations, 12 isolated, 12 stale rejected, 36 claims retained"
