-- Disposable channel CI only: mirror canonical wallet tables, never install in production.
create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
grant usage on schema private to service_role;
create table private.wallet_identities(id uuid primary key,network text not null,raw_address text not null,unique(network,raw_address));
create table private.wallet_identity_sessions(auth_user_id uuid primary key,wallet_identity_id uuid not null references private.wallet_identities(id),proof_expires_at timestamptz not null);
grant select,insert,update on private.wallet_identities,private.wallet_identity_sessions to service_role;
