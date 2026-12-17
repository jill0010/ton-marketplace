-- Disposable lab only: no privileges granted to external/client roles.
begin;
create role r5_lab_untrusted nologin;
do $$
begin
 if has_schema_privilege('r5_lab_untrusted','r5_revocation_lab','USAGE') then raise exception 'unexpected schema usage'; end if;
 if has_table_privilege('r5_lab_untrusted','r5_revocation_lab.attempt','SELECT,INSERT,UPDATE,DELETE') then raise exception 'unexpected table access'; end if;
 if has_function_privilege('r5_lab_untrusted','r5_revocation_lab.accept_verified(uuid,text,text,text)','EXECUTE')
 or has_function_privilege('r5_lab_untrusted','r5_revocation_lab.revoke_attempt(uuid,text,text,text)','EXECUTE')
 or has_function_privilege('r5_lab_untrusted','r5_revocation_lab.is_valid(uuid,text,text,text)','EXECUTE') then raise exception 'unexpected function execution'; end if;
end $$;
set local role r5_lab_untrusted;
do $$
begin
 begin
  perform 1 from r5_revocation_lab.attempt;
  raise exception 'untrusted table read allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform r5_revocation_lab.accept_verified('00000000-0000-4000-8000-000000000001','fixture','fixture','fixture');
  raise exception 'untrusted verification allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform r5_revocation_lab.revoke_attempt('00000000-0000-4000-8000-000000000001','fixture','fixture','fixture');
  raise exception 'untrusted revocation allowed';
 exception when insufficient_privilege then null; end;
 begin
  perform r5_revocation_lab.is_valid('00000000-0000-4000-8000-000000000001','fixture','fixture','fixture');
  raise exception 'untrusted status allowed';
 exception when insufficient_privilege then null; end;
 raise notice 'PASS low-privilege role denied direct table and all three functions';
end $$;
reset role;
do $$
declare
 a uuid := '00000000-0000-4000-8000-000000000021';
 b uuid := '00000000-0000-4000-8000-000000000022';
 t timestamptz := clock_timestamp();
begin
 insert into r5_revocation_lab.attempt(id,actor,session_id,identity_revision,issued_at,challenge_expires_at)
 values (a,'actor-a','session-a','revision-a',t-interval '1 second',t+interval '120 seconds'),
        (b,'actor-a','session-b','revision-b',t-interval '1 second',t+interval '120 seconds');
 if r5_revocation_lab.accept_verified(a,'actor-b','session-a','revision-a') then raise exception 'wrong actor accepted'; end if;
 if r5_revocation_lab.revoke_attempt(a,'actor-a','session-a','revision-b') then raise exception 'wrong revision revoked'; end if;
 if not r5_revocation_lab.accept_verified(a,'actor-a','session-a','revision-a') then raise exception 'owner A verification failed'; end if;
 if not r5_revocation_lab.accept_verified(b,'actor-a','session-b','revision-b') then raise exception 'owner B verification failed'; end if;
 if r5_revocation_lab.revoke_attempt(a,'actor-a','session-b','revision-b') then raise exception 'cross-session revoke accepted'; end if;
 if not r5_revocation_lab.revoke_attempt(a,'actor-a','session-a','revision-a') then raise exception 'owner revocation failed'; end if;
 if r5_revocation_lab.is_valid(a,'actor-a','session-a','revision-a') then raise exception 'revoked state valid'; end if;
 if not r5_revocation_lab.is_valid(b,'actor-a','session-b','revision-b') then raise exception 'independent session affected'; end if;
 raise notice 'PASS actor, revision and independent session boundaries';
end $$;
rollback;
