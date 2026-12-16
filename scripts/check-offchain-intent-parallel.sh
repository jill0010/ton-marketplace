#!/usr/bin/env bash
# CI-only: caller supplies its disposable PostgreSQL Docker container.
set -euo pipefail
db="${1:?disposable CI container required}"
[[ "$db" == channel-admin-ci-* ]] || exit 2
psql_ci(){ docker exec -i "$db" psql -h 127.0.0.1 -U postgres -d postgres -X -v ON_ERROR_STOP=1 "$@"; }
psql_ci <<'SQL'
create or replace function public.get_current_ton_wallet_identity(uuid)
returns table(wallet_address text,network text,proof_expires_at timestamptz)
language sql as $fn$
 select case $1 when '10000000-0000-4000-8000-000000000241'::uuid then '0:'||repeat('b',64)
 when '10000000-0000-4000-8000-000000000242'::uuid then '0:'||repeat('c',64) end,'-239'::text,now()+interval '1 hour'
$fn$;
insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,verified_at,expires_at) values
('10000000-0000-4000-8000-000000000251','10000000-0000-4000-8000-000000000241','999002041','p22parallel-a','p22parallel_a',now(),now()+interval '1 hour'),
('10000000-0000-4000-8000-000000000252','10000000-0000-4000-8000-000000000242','999002042','p22parallel-b','p22parallel_b',now(),now()+interval '1 hour');
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
values('-100999002041','999002043','p22parallelasset','P2.2 parallel fixture','listed',20000000000,'0:'||repeat('a',64));
create table public.p22_parallel_results(worker text primary key,preview jsonb,entered_at timestamptz,leaving_at timestamptz);
grant select,insert,update on public.p22_parallel_results to service_role;
SQL
worker(){
 psql_ci -v worker="$1" -v actor="$2" -v session="$3" -v tid="$4" -v uname="$5" -v wallet="$6" <<'SQL'
begin;
set local role service_role;
set local statement_timeout='20s';
insert into public.p22_parallel_results(worker,preview,entered_at)
select :'worker',public.v4_offchain_prepare_intent(:'actor'::uuid,:'session'::uuid,:'tid',verified_at,'-100999002041','20000000000','0:'||repeat(:'wallet',64),:'uname',gen_random_uuid()),clock_timestamp()
from public.v4_telegram_identities where session_id=:'session'::uuid;
select pg_sleep(4);
update public.p22_parallel_results set leaving_at=clock_timestamp() where worker=:'worker';
commit;
SQL
}
worker A 10000000-0000-4000-8000-000000000241 10000000-0000-4000-8000-000000000251 999002041 p22parallel_a b &
a=$!
worker B 10000000-0000-4000-8000-000000000242 10000000-0000-4000-8000-000000000252 999002042 p22parallel_b c &
b=$!
rc=0
wait "$a" || rc=1
wait "$b" || rc=1
test "$rc" = 0
psql_ci <<'SQL'
do $fn$ begin
 if (select count(*) from public.p22_parallel_results where preview->>'status'='prepared' and preview->>'payment_enabled'='false' and preview->>'may_broadcast'='false')<>2 then raise exception 'Two previews did not succeed';end if;
 if (select max(entered_at)>=min(leaving_at) from public.p22_parallel_results) then raise exception 'Workers did not overlap';end if;
 if (select count(distinct preview->>'id') from public.p22_parallel_results)<>2 then raise exception 'Duplicate intent id';end if;
 if (public.v4_offchain_catalog('-100999002041',0)->0->>'reserved')::boolean is distinct from false then raise exception 'Parallel preview locked listing';end if;
 if exists(select 1 from public.v4_offchain_orders where chat_id='-100999002041') or exists(select 1 from public.v4_offchain_delivery where chat_id='-100999002041') then raise exception 'Parallel preview created trade';end if;
end $fn$;
SQL
echo "P2.2: two overlapping buyer transactions prepared without a sale lock"
