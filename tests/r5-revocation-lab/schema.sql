-- Isolated candidate for ephemeral CI PostgreSQL only. NOT a Supabase migration.
-- Caller must already have authenticated identity and verified cryptographic proof.
-- No live database, wallet address, token, signature, or chain interaction.
create schema r5_revocation_lab;
revoke all on schema r5_revocation_lab from public;
create table r5_revocation_lab.attempt (
  id uuid primary key,
  actor text not null,
  session_id text not null,
  identity_revision text not null,
  issued_at timestamptz not null,
  challenge_expires_at timestamptz not null,
  verified_at timestamptz,
  revoked_at timestamptz,
  check (challenge_expires_at > issued_at),
  check (verified_at is null or (verified_at >= issued_at and verified_at < challenge_expires_at))
);
revoke all on r5_revocation_lab.attempt from public;

-- The same row lock serializes verification completion and revocation.
-- No operation deletes a challenge or clears its consumed/revoked marker.
create function r5_revocation_lab.accept_verified(a uuid, who text, sid text, rev text)
returns boolean language plpgsql set search_path = '' as $$
declare row_state r5_revocation_lab.attempt%rowtype; t timestamptz;
begin
  select * into row_state from r5_revocation_lab.attempt
    where id=a and actor=who and session_id=sid and identity_revision=rev for update;
  if not found then return false; end if;
  t := pg_catalog.clock_timestamp();
  if row_state.revoked_at is not null or row_state.verified_at is not null
    or t < row_state.issued_at or t >= row_state.challenge_expires_at then return false; end if;
  update r5_revocation_lab.attempt set verified_at=t where id=a;
  return true;
end $$;

create function r5_revocation_lab.revoke_attempt(a uuid, who text, sid text, rev text)
returns boolean language plpgsql set search_path = '' as $$
declare row_state r5_revocation_lab.attempt%rowtype;
begin
  select * into row_state from r5_revocation_lab.attempt
    where id=a and actor=who and session_id=sid and identity_revision=rev for update;
  if not found then return false; end if;
  if row_state.revoked_at is null then
    update r5_revocation_lab.attempt set revoked_at=pg_catalog.clock_timestamp() where id=a;
  end if;
  return true;
end $$;

create function r5_revocation_lab.is_valid(a uuid, who text, sid text, rev text)
returns boolean language sql set search_path = '' as $$
  select exists(select 1 from r5_revocation_lab.attempt
    where id=a and actor=who and session_id=sid and identity_revision=rev
      and verified_at is not null and revoked_at is null
      and verified_at + interval '300 seconds' > pg_catalog.clock_timestamp())
$$;
revoke all on all functions in schema r5_revocation_lab from public;
