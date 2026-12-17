-- REVIEW ONLY. Not a migration. Never apply outside explicitly approved staging adaptation.
-- The fixture CI executes this against synthetic tables in a disposable database.
alter table public.v4_offchain_test_wallet_challenges add column revoked_at timestamptz;

-- Login adapter must provision one guard for each newly verified identity revision.
-- Never reopen a closed guard. All candidate issuance, consume, revoke and logout use this lock first.
create table v4_channel_admin_private.r5_session_guard (
 actor uuid not null, session_id uuid not null, telegram_id text not null,
 revision timestamptz not null, closed_at timestamptz,
 primary key(actor,session_id,telegram_id,revision)
);
alter table v4_channel_admin_private.r5_session_guard enable row level security;
revoke all on v4_channel_admin_private.r5_session_guard from public,anon,authenticated;
grant select,update on v4_channel_admin_private.r5_session_guard to service_role;
create function v4_channel_admin_private.r5_lock_session(a uuid,s uuid,i text,r timestamptz)
returns boolean language plpgsql set search_path='' as $
declare g v4_channel_admin_private.r5_session_guard%rowtype;
begin
 select * into g from v4_channel_admin_private.r5_session_guard x where x.actor=a and x.session_id=s and x.telegram_id=i and x.revision=r for update;
 if not found or g.closed_at is not null then return false;end if;
 return coalesce(v4_channel_admin_private.eligibility_session_exists(a,s,i,r),false);
end $;
revoke all on function v4_channel_admin_private.r5_lock_session(uuid,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function v4_channel_admin_private.r5_lock_session(uuid,uuid,text,timestamptz) to service_role;

create function public.r5_issue_test_wallet_attempt(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language plpgsql set search_path='' as $
declare t timestamptz;
begin
 if p_payload is null or p_payload !~ '^offchain-test-v1:[0-9a-f]{64}
create or replace function public.v4_offchain_consume_test_wallet_challenge(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text,p_wallet text,p_timestamp bigint)
returns boolean language plpgsql set search_path='' as $$
declare c public.v4_offchain_test_wallet_challenges%rowtype; ts timestamptz;
begin
 if p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' or p_wallet='0:'||repeat('0',64) or p_timestamp is null then return false;end if;
 if not v4_channel_admin_private.r5_lock_session(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 select * into c from public.v4_offchain_test_wallet_challenges x where x.payload=p_payload and x.buyer_actor=p_actor and x.buyer_session=p_session and x.buyer_id=p_id and x.buyer_verified_at=p_verified_at for update;
 if not found then return false;end if;
 ts:=clock_timestamp();
 if c.revoked_at is not null or c.expires_at<=ts or not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) or p_timestamp not between floor(extract(epoch from c.issued_at))-5 and floor(extract(epoch from ts))+5 then return false;end if;
 insert into public.v4_offchain_test_wallet_proofs(payload,wallet,verified_at,expires_at) values(c.payload,p_wallet,ts,ts+interval '5 minutes') on conflict do nothing;
 return found;
end $$;

create function public.r5_revoke_test_wallet_attempt(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language plpgsql set search_path='' as $$
declare c public.v4_offchain_test_wallet_challenges%rowtype;
begin
 if not v4_channel_admin_private.r5_lock_session(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 select * into c from public.v4_offchain_test_wallet_challenges x where x.payload=p_payload and x.buyer_actor=p_actor and x.buyer_session=p_session and x.buyer_id=p_id and x.buyer_verified_at=p_verified_at for update;
 if not found or not v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 if c.revoked_at is null then update public.v4_offchain_test_wallet_challenges set revoked_at=clock_timestamp() where payload=p_payload;end if;
 return true;
end $$;

-- All future consumers must use revocation-aware validity, not expiry alone.
create function public.r5_test_wallet_attempt_valid(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language sql set search_path='' as $$
 select coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) and exists(select 1 from v4_channel_admin_private.r5_session_guard g where g.actor=p_actor and g.session_id=p_session and g.telegram_id=p_id and g.revision=p_verified_at and g.closed_at is null) and exists(
 select 1 from public.v4_offchain_test_wallet_challenges c join public.v4_offchain_test_wallet_proofs p on c.payload=p.payload
 where c.payload=p_payload and c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at and c.revoked_at is null and p.expires_at>clock_timestamp())
$$;
revoke all on function public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) from public,anon,authenticated;
revoke all on function public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
revoke all on function public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint) to service_role;
grant execute on function public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text) to service_role;
grant execute on function public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text) to service_role;
 or not v4_channel_admin_private.r5_lock_session(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 t:=clock_timestamp();
 insert into public.v4_offchain_test_wallet_challenges(payload,buyer_actor,buyer_session,buyer_id,buyer_verified_at,issued_at,expires_at) values(p_payload,p_actor,p_session,p_id,p_verified_at,t,t+interval '120 seconds') on conflict do nothing;
 return found;
end $;
-- Closes this identity revision and invalidates all its attempts atomically, but
-- is NOT a complete Telegram or Supabase logout. The outer adapter must finish logout.
create function public.r5_close_wallet_session(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns boolean language plpgsql set search_path='' as $
declare g v4_channel_admin_private.r5_session_guard%rowtype; t timestamptz;
begin
 select * into g from v4_channel_admin_private.r5_session_guard x where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at for update;
 if not found then return false;end if;
 if g.closed_at is not null then return true;end if;
 if not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) then return false;end if;
 t:=clock_timestamp();
 update v4_channel_admin_private.r5_session_guard x set closed_at=t where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at;
 update public.v4_offchain_test_wallet_challenges x set revoked_at=t where x.buyer_actor=p_actor and x.buyer_session=p_session and x.buyer_id=p_id and x.buyer_verified_at=p_verified_at and x.revoked_at is null;
 return true;
end $;
revoke all on function public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text) from public,anon,authenticated;
revoke all on function public.r5_close_wallet_session(uuid,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text) to service_role;
grant execute on function public.r5_close_wallet_session(uuid,uuid,text,timestamptz) to service_role;

-- Session guard first, challenge row second: consistent lock order.
create or replace function public.v4_offchain_consume_test_wallet_challenge(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text,p_wallet text,p_timestamp bigint)
returns boolean language plpgsql set search_path='' as $$
declare c public.v4_offchain_test_wallet_challenges%rowtype; ts timestamptz;
begin
 if p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' or p_wallet='0:'||repeat('0',64) or p_timestamp is null then return false;end if;
 if not v4_channel_admin_private.r5_lock_session(p_actor,p_session,p_id,p_verified_at) then return false;end if;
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
 if not v4_channel_admin_private.r5_lock_session(p_actor,p_session,p_id,p_verified_at) then return false;end if;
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
