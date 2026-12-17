-- Disposable test database only. No actual Supabase data.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema v4_channel_admin_private;
create table v4_channel_admin_private.fixture_sessions(actor uuid,session_id uuid,id text,revision timestamptz,primary key(actor,session_id,id,revision));
create function v4_channel_admin_private.eligibility_session_exists(a uuid,s uuid,i text,r timestamptz) returns boolean language sql set search_path='' as $$select exists(select 1 from v4_channel_admin_private.fixture_sessions f where f.actor=a and f.session_id=s and f.id=i and f.revision=r)$$;
create table public.v4_offchain_test_wallet_challenges(payload text primary key,buyer_actor uuid not null,buyer_session uuid not null,buyer_id text not null,buyer_verified_at timestamptz not null,issued_at timestamptz not null,expires_at timestamptz not null);
create table public.v4_offchain_test_wallet_proofs(payload text primary key references public.v4_offchain_test_wallet_challenges(payload),wallet text not null,verified_at timestamptz not null,expires_at timestamptz not null);
revoke all on schema v4_channel_admin_private from public,anon,authenticated;
revoke all on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) from public,anon,authenticated;
grant usage on schema v4_channel_admin_private to service_role;
grant select on v4_channel_admin_private.fixture_sessions to service_role;
grant execute on function v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz) to service_role;
alter table public.v4_offchain_test_wallet_challenges enable row level security;
alter table public.v4_offchain_test_wallet_proofs enable row level security;
revoke all on public.v4_offchain_test_wallet_challenges,public.v4_offchain_test_wallet_proofs from public,anon,authenticated;
grant select,insert,update on public.v4_offchain_test_wallet_challenges to service_role;
grant select,insert on public.v4_offchain_test_wallet_proofs to service_role;
