#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
names=(stablecoin stablecoin-checkout evm-promotion tron-promotion ton-promotion paid-notification evm-auto-scan refunds payment-exceptions unmatched free-scan fast-payment retire-untested-routes)
counts=(0 1 1 1 1 2 3 3 2 2 2 8 0)
for i in "${!names[@]}"; do
 file="supabase/operations/v4-premium-${names[i]}.sql"
 test -s "$file"
 test "$(grep -ic '^begin;$' "$file")" = 1
 test "$(grep -ic '^commit;$' "$file")" = 1
 test "$(grep -ic '^create or replace function' "$file" || true)" = "${counts[i]}"
 test "$( { grep -oF '$$' "$file" || true; } | wc -l | tr -d ' ')" = "$((counts[i]*2))"
done
printf 'BEGIN;\n'
for name in "${names[@]}"; do
 sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/Id' "supabase/operations/v4-premium-${name}.sql"
 printf '\n'
done
printf 'COMMIT;\n'
