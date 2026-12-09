#!/usr/bin/env bash
# Generate one atomic SQL upgrade for the confirmed existing, empty, disabled Ads base installation.
# No DB connection or secret access. Never include fixture SQL.
set -euo pipefail
cd "$(dirname "$0")"
if [[ $# != 0 ]]; then echo 'Usage: bash prepare-v4-ads-upgrade.sh > v4-ads-upgrade.sql' >&2; exit 1; fi
files=(v4-ads-moderation.sql v4-ads-moderation-external.sql v4-ads-moderation-decisions.sql v4-ads-moderation-images.sql v4-ads-moderation-compensation.sql)
for f in "${files[@]}"; do
  [[ $(grep -c '^begin;$' "$f") = 1 && $(grep -c '^commit;$' "$f") = 1 ]]
  [[ $(awk '!/^--/ && NF {print; exit}' "$f") = 'begin;' ]]
  [[ $(awk '!/^--/ && NF {line=$0} END {print line}' "$f") = 'commit;' ]]
done
cat <<'SQL'
-- Upgrade existing base Ads install only; do not reinstall or create fixture data.
begin;
set local lock_timeout='10s';
select pg_advisory_xact_lock(20261208,4401);
do $preflight$
begin
  if (select array_agg(c.relname::text order by c.relname::text) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and left(c.relname,4)='ads_') is distinct from array['ads_accounts','ads_admin_audit','ads_billing_settings','ads_campaigns','ads_charges','ads_click_dedup','ads_coupon_spends','ads_coupons','ads_daily_stats','ads_deposit_observer_status','ads_deposits','ads_fixed_bookings','ads_ledger','ads_official_content','ads_transfers','ads_view_receipts']::text[]
  then raise exception 'Ads base inventory mismatch; upgrade already applied, incomplete or absent';end if;
end $preflight$;
lock table public.ads_accounts,public.ads_ledger,public.ads_coupons,public.ads_campaigns,public.ads_official_content,public.ads_admin_audit,public.ads_daily_stats,public.ads_billing_settings,public.ads_deposits,public.ads_transfers,public.ads_charges,public.ads_coupon_spends,public.ads_fixed_bookings,public.ads_view_receipts,public.ads_click_dedup,public.ads_deposit_observer_status in access exclusive mode;
do $preflight$
begin
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and left(c.relname,4)='ads_' and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
    or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(p.proname,4)='ads_' and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))
  then raise exception 'Ads security mismatch';end if;
  if not exists(select 1 from public.ads_billing_settings where id=1 and not enabled and desktop_cpc_nano=0 and mobile_cpc_nano=0 and fixed_daily_nano=0)
    or exists(select 1 from public.ads_accounts) or exists(select 1 from public.ads_ledger) or exists(select 1 from public.ads_deposits) or exists(select 1 from public.ads_charges) or exists(select 1 from public.ads_fixed_bookings)
  then raise exception 'Ads not in empty disabled staging state; stop and inspect';end if;
end $preflight$;
SQL
for f in "${files[@]}"; do
  sed '/^begin;$/d; /^commit;$/d' "$f"
done
cat <<'SQL'
do $verify$
begin
  if (select array_agg(c.relname::text order by c.relname::text) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and left(c.relname,4)='ads_') is distinct from array['ads_accounts','ads_admin_audit','ads_appeals','ads_billing_settings','ads_campaigns','ads_charges','ads_click_dedup','ads_coupon_spends','ads_coupons','ads_daily_stats','ads_deposit_observer_status','ads_deposits','ads_external_review_attempts','ads_fixed_bookings','ads_fixed_stops','ads_ledger','ads_moderation_settings','ads_official_content','ads_reports','ads_transfers','ads_view_receipts']::text[]
  then raise exception 'Ads final inventory mismatch';end if;
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and left(c.relname,4)='ads_' and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
    or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and left(p.proname,4)='ads_' and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))
  then raise exception 'Ads security mismatch';end if;
  if not exists(select 1 from public.ads_billing_settings where id=1 and not enabled and desktop_cpc_nano=0 and mobile_cpc_nano=0 and fixed_daily_nano=0)
    or exists(select 1 from public.ads_accounts) or exists(select 1 from public.ads_ledger) or exists(select 1 from public.ads_deposits) or exists(select 1 from public.ads_charges) or exists(select 1 from public.ads_fixed_bookings)
  then raise exception 'Ads not in empty disabled staging state; stop and inspect';end if;
  if not exists(select 1 from public.ads_moderation_settings where id=1 and mode='manual' and not external_enabled and not enforce_unsafe_url and cardinality(trusted_hosts)=0)
  then raise exception 'Unexpected moderation release state';end if;
end $verify$;
commit;
SQL
