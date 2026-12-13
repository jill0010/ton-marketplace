#!/usr/bin/env bash
# Emit the exact ordered SQL for a fresh isolated database; never connect.
# Existing Telegram login schema is a prerequisite, not reinstalled.
set -euo pipefail
cd "$(dirname "$0")/../../.."
printf '%s\n' 'begin;'
for f in v4-nft-auctions.sql v4-nft-auctions-broadcast.sql v4-nft-auctions-testnet-pilot.sql v4-nft-auctions-customer-alerts.sql v4-nft-auctions-pilot-review.sql; do
  [[ -f "supabase/operations/$f" ]]
  sed -E '/^[[:space:]]*(begin|commit);[[:space:]]*$/Id' "supabase/operations/$f"
  printf '\n'
done
printf '%s\n' 'commit;'
