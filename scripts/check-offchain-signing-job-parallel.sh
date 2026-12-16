#!/usr/bin/env bash
# CI-only disposable PostgreSQL; two independent transactions race for one review.
set -euo pipefail
db="${1:?disposable container required}"
[[ "$db" == channel-admin-ci-* && "${CI:-}" == true && "${GITHUB_ACTIONS:-}" == true ]] || exit 2
psql_ci(){ docker exec -i "$db" psql -h 127.0.0.1 -U postgres -d postgres -X -qAt -v ON_ERROR_STOP=1 "$@"; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
worker(){
 psql_ci -v worker="$1" <<'SQL'
begin;
set local role service_role;
set local statement_timeout='15s';
select public.v4_offchain_bind_signing_job(buyer_actor,buyer_session,buyer_id,buyer_verified_at,id,
 jsonb_build_object('networkGlobalId',-3,'reviewId',id,'reviewHash',repeat('1',64),'quoteHash',repeat(:'worker',64),'termsHash',repeat('3',64),'anchorHash',repeat('4',64),'payUntil',floor(extract(epoch from expires_at)))) is not null
from public.v4_offchain_eligibility_reviews where buyer_id='999003301' and id not in(select review_id from public.v4_offchain_signing_jobs where request->>'quoteHash'=repeat('2',64));
select pg_sleep(2);
commit;
SQL
}
worker 5 >"$tmp/a" & a=$!
worker 6 >"$tmp/b" & b=$!
rc=0;wait "$a" || rc=1;wait "$b" || rc=1;test "$rc" = 0
test "$(cat "$tmp/a" "$tmp/b" | grep -cx t)" = 1
test "$(cat "$tmp/a" "$tmp/b" | grep -cx f)" = 1
claim(){
 psql_ci <<'SQL'
begin;
set local role service_role;
select public.v4_offchain_claim_signing_job(review_id,request,1,repeat('c',64))
from public.v4_offchain_signing_jobs where request->>'quoteHash'=repeat('2',64);
select pg_sleep(1);
commit;
SQL
}
claim >"$tmp/c" & a=$!
claim >"$tmp/d" & b=$!
rc=0;wait "$a" || rc=1;wait "$b" || rc=1;test "$rc" = 0
test "$(cat "$tmp/c" "$tmp/d" | grep -cx t)" = 1
test "$(cat "$tmp/c" "$tmp/d" | grep -cx f)" = 1
psql_ci <<'SQL'
do $fn$ begin
 if (select count(*) from public.v4_offchain_signing_jobs j join public.v4_offchain_eligibility_reviews r on r.id=j.review_id where r.buyer_id='999003301' and r.consumed_at=j.consumed_at)<>2 then raise exception 'Atomic job count mismatch';end if;
 if (select count(*) from public.v4_offchain_signer_claims c join public.v4_offchain_signing_jobs j on j.review_id=c.review_id where j.request->>'quoteHash'=repeat('2',64))<>2 then raise exception 'Signer claim count mismatch';end if;
end $fn$;
SQL
echo "P3.3 two independent DB transactions: one job and one signer claim per key"
