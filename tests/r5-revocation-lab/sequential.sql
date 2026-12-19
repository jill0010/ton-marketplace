-- Ephemeral synthetic fixtures. No real identity or proof material.
begin;
do $$
declare
 a uuid := '00000000-0000-4000-8000-000000000001';
 b uuid := '00000000-0000-4000-8000-000000000002';
 c uuid := '00000000-0000-4000-8000-000000000003';
 d uuid := '00000000-0000-4000-8000-000000000004';
 t timestamptz := clock_timestamp();
 original_revocation timestamptz;
begin
 insert into r5_revocation_lab.attempt(id,actor,session_id,identity_revision,issued_at,challenge_expires_at)
 select x,'fixture-actor','fixture-session-a','fixture-rev-a',t-interval '1 second',t+interval '120 seconds' from unnest(array[a,b]) x;
 insert into r5_revocation_lab.attempt values(c,'fixture-actor','fixture-session-a','fixture-rev-a',t-interval '10 minutes',t-interval '8 minutes',null,null);
 insert into r5_revocation_lab.attempt values(d,'fixture-actor','fixture-session-a','fixture-rev-a',t-interval '10 minutes',t-interval '8 minutes',t-interval '9 minutes',null);
 if r5_revocation_lab.is_valid(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'unverified accepted'; end if;
 if r5_revocation_lab.revoke_attempt(a,'fixture-actor','fixture-session-b','fixture-rev-a') then raise exception 'cross-session revoke'; end if;
 if r5_revocation_lab.accept_verified(a,'fixture-actor','fixture-session-b','fixture-rev-a') then raise exception 'cross-session verify'; end if;
 if r5_revocation_lab.accept_verified(a,'fixture-actor','fixture-session-a','fixture-rev-b') then raise exception 'revision mismatch'; end if;
 if not r5_revocation_lab.accept_verified(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'verification failed'; end if;
 if not r5_revocation_lab.is_valid(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'valid state missing'; end if;
 if r5_revocation_lab.is_valid(a,'fixture-actor','fixture-session-b','fixture-rev-a') then raise exception 'cross-session read'; end if;
 if r5_revocation_lab.accept_verified(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'duplicate accepted'; end if;
 if not r5_revocation_lab.revoke_attempt(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'revocation failed'; end if;
 select revoked_at into original_revocation from r5_revocation_lab.attempt where id=a;
 if not r5_revocation_lab.revoke_attempt(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'idempotence failed'; end if;
 if not exists(select 1 from r5_revocation_lab.attempt where id=a and verified_at is not null and revoked_at=original_revocation) then raise exception 'tombstone lost'; end if;
 if r5_revocation_lab.is_valid(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'revoked proof valid'; end if;
 if r5_revocation_lab.accept_verified(a,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'revoked proof replay'; end if;
 if not r5_revocation_lab.revoke_attempt(b,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'pending cancel failed'; end if;
 if r5_revocation_lab.accept_verified(b,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'late completion accepted'; end if;
 if r5_revocation_lab.accept_verified(c,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'expired challenge accepted'; end if;
 if r5_revocation_lab.is_valid(d,'fixture-actor','fixture-session-a','fixture-rev-a') then raise exception 'expired verification accepted'; end if;
 raise notice 'R5 revocation lab: all sequential synthetic assertions passed';
end $$;
rollback;
