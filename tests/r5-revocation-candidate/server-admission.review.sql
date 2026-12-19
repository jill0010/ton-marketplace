-- REVIEW ONLY: run after review-only.sql and lifecycle.review.sql in disposable fixtures.
-- One outstanding attempt per live identity revision, even when browser storage disappears.
create function public.r5_wallet_session_state(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz)
returns text language plpgsql set search_path='' as $r5state$
declare g v4_channel_admin_private.r5_session_guard%rowtype; t timestamptz;
begin
 select * into g from v4_channel_admin_private.r5_session_guard x
 where x.actor=p_actor and x.session_id=p_session and x.telegram_id=p_id and x.revision=p_verified_at for update;
 if not found or not coalesce(v4_channel_admin_private.eligibility_session_exists(p_actor,p_session,p_id,p_verified_at),false) then return 'unavailable';end if;
 if g.closed_at is not null then return 'closed';end if;
 t:=clock_timestamp();
 if exists(select 1 from public.v4_offchain_test_wallet_challenges c left join public.v4_offchain_test_wallet_proofs p on p.payload=c.payload
 where c.buyer_actor=p_actor and c.buyer_session=p_session and c.buyer_id=p_id and c.buyer_verified_at=p_verified_at
 and c.revoked_at is null and (c.expires_at>t or p.expires_at>t)) then return 'pending';end if;
 return 'ready';
end $r5state$;
create or replace function public.r5_issue_test_wallet_attempt(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_payload text)
returns boolean language plpgsql set search_path='' as $r5issue$
declare t timestamptz;
begin
 if p_payload is null or p_payload !~ '^offchain-test-v1:[0-9a-f]{64}$' then return false;end if;
 if public.r5_wallet_session_state(p_actor,p_session,p_id,p_verified_at) is distinct from 'ready' then return false;end if;
 t:=clock_timestamp();
 insert into public.v4_offchain_test_wallet_challenges(payload,buyer_actor,buyer_session,buyer_id,buyer_verified_at,issued_at,expires_at)
 values(p_payload,p_actor,p_session,p_id,p_verified_at,t,t+interval '120 seconds') on conflict do nothing;
 return found;
end $r5issue$;
revoke all on function public.r5_wallet_session_state(uuid,uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.r5_wallet_session_state(uuid,uuid,text,timestamptz) to service_role;
