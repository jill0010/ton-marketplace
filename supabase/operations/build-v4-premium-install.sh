#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
# Build a single atomic SQL package on stdout. Does not connect to production.
printf 'BEGIN;\n'
for name in stablecoin stablecoin-checkout evm-promotion tron-promotion ton-promotion paid-notification evm-auto-scan refunds payment-exceptions unmatched; do
  file="supabase/operations/v4-premium-${name}.sql"
  test -s "$file"
  sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/Id' "$file"
  printf '\n'
done
printf 'COMMIT;\n'
