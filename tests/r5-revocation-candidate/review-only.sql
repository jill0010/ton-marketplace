-- REVIEW ONLY. Not a migration. Never apply outside explicitly approved staging adaptation.
-- The fixture CI executes this against synthetic tables in a disposable database.
alter table public.v4_offchain_test_wallet_challenges add column revoked_at timestamptz;

-- Both consume and revoke serialize on the same challenge row.
create or replace function public.v4_offchain_consume_test_wallet_challenge(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text,p_wallet text,p_timestamp bigint)
returns boolean language plpgsql set search_path='' as $$
declare c public.v4_offchain_test_wallet_challenges%rowtype; ts timestamptz;
begin
 if p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' or p_wallet='0:'||repeat('0',64) or p_timestamp is null then return false;end if;
 select * into c from public.v4_offchain_test_wallet_challenges x where x.payload=p_payload and x.buyer_actor=p_actor and x.buyer_session=p_session and x.buyer_id=p_id and x.buyer_verified_at=p_verified_at for update;
 if not found then return false;end if;
 ts:=clock_timestamp();
 if c.revoked_at is not null or c.expires_at<=ts or not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) or p_timestamp not between floor(extract(epoch from c.issued_at))-5 and floor(extract(epoch from ts))+5 then return false;end if;
 insert into public.v4_offchain_test_wallet_proofs(payload,wallet,verified_at,expires_at) values(c.payload,p_wallet,ts,ts+interval '5 minutes') on conflict do nothing;
 return found;
end $$;

create function public.r5_revoke_test_wallet_attempt(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language plpgsql set search_path='' as $$
declare c public.v4_offchain_test_wallet_challenges%rowtype;
begin
 select * into c from public.v4_offchain_test_wallet_challenges x where x.payload=p_payload and x.buyer_actor=p_actor and x.buyer_session=p_session and x.buyer_id=p_id and x.buyer_verified_at=p_verified_at for update;
 if not found or not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 if c.revoked_at is null then update public.v4_offchain_test_wallet_challenges set revoked_at=clock_timestamp() where payload=p_payload;end if;
 return true;
end $$;

-- All future consumers must use revocation-aware validity, not expiry alone.
create function public.r5_test_wallet_attempt_valid(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language sql set search_path='' as $$
 select v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) and exists(
 select 1 from public.v4_offchain_test_wallet_challenges c join public.v4_offchain_test_wallet_proofs p on c.payload=p.payload
 where c.payload=p_payload and c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at and c.revoked_at is null and p.expires_at>clock_timestamp())
$$;
revoke all on function public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) from public,anon,authenticated;
revoke all on function public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
revoke all on function public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) to service_role;
grant execute on function public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text) to service_role;
grant execute on function public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text) to service_role;
