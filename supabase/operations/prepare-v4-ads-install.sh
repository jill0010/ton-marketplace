#!/usr/bin/env bash
# Emit a single reviewed installation transaction; never connect to production.
set -euo pipefail
cd "$(dirname "$0")"
if [[ $# != 0 ]]; then echo 'Usage: bash prepare-v4-ads-install.sh > v4-ads-install.sql' >&2; exit 1; fi
files=(v4-ads.sql v4-ads-commerce.sql)
for f in "${files[@]}"; do
  [[ $(grep -c '^begin;$' "$f") = 1 && $(grep -c '^commit;$' "$f") = 1 ]]
  [[ $(awk '!/^--/ && NF {print; exit}' "$f") = 'begin;' ]]
  [[ $(awk '!/^--/ && NF {line=$0} END {print line}' "$f") = 'commit;' ]]
done
cat <<'SQL'
-- Unified V4 Ads: fresh schema only. No fixture data, payments or activation.
begin;
select pg_advisory_xact_lock(20261208, 4401);
do $install$
begin
  if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and left(c.relname,4)='ads_')
    or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and left(p.proname,4)='ads_') then
    raise exception 'Ads schema already present; inspect existing installation, do not recreate';
  end if;
end $install$;
SQL
for f in "${files[@]}"; do
  sed '/^begin;$/d; /^commit;$/d' "$f"
done
cat <<'SQL'
do $verify$
begin
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and left(c.relname,4)='ads_') <> 16
    or exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' and left(c.relname,4)='ads_'
      and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')
       or has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
    or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and left(p.proname,4)='ads_'
      and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))
  then raise exception 'Ads install security or inventory mismatch'; end if;
  if not exists(select 1 from public.ads_billing_settings where id=1 and not enabled
    and desktop_cpc_nano=0 and mobile_cpc_nano=0 and fixed_daily_nano=0)
    or exists(select 1 from public.ads_accounts)
    or exists(select 1 from public.ads_ledger)
    or exists(select 1 from public.ads_deposits)
  then raise exception 'Ads initial state is not empty and disabled'; end if;
end $verify$;
commit;
SQL
