begin;
create table public.v4_telegram_login_challenges (
 session_id uuid primary key, actor uuid not null,
 state text not null check(state ~ '^[A-Za-z0-9_-]{43}$'),
 verifier text not null check(verifier ~ '^[A-Za-z0-9_-]{43}$'),
 nonce text not null check(nonce ~ '^[A-Za-z0-9_-]{43}$'),
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '5 minutes',
 claimed_at timestamptz
);
create table public.v4_telegram_identities (
 session_id uuid primary key, actor uuid not null, telegram_id text not null check(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 subject text not null check(length(subject) between 1 and 128),
 username text, display_name text, verified_at timestamptz not null default now(), expires_at timestamptz not null
);
alter table public.v4_telegram_login_challenges enable row level security;
alter table public.v4_telegram_identities enable row level security;
revoke all on public.v4_telegram_login_challenges,public.v4_telegram_identities from public,anon,authenticated;
grant select,insert,update,delete on public.v4_telegram_login_challenges,public.v4_telegram_identities to service_role;
create function public.v4_telegram_login_start(p_actor uuid,p_session uuid,p_state text,p_verifier text,p_nonce text)
returns boolean language plpgsql set search_path='' as $$
begin
 insert into public.v4_telegram_login_challenges(session_id,actor,state,verifier,nonce)
 values(p_session,p_actor,p_state,p_verifier,p_nonce)
 on conflict(session_id) do update set actor=excluded.actor,state=excluded.state,verifier=excluded.verifier,nonce=excluded.nonce,created_at=now(),expires_at=now()+interval '5 minutes',claimed_at=null
 where v4_telegram_login_challenges.actor=p_actor and v4_telegram_login_challenges.created_at<=now()-interval '10 seconds';
 return found;
end $$;
create function public.v4_telegram_login_claim(p_actor uuid,p_session uuid,p_state text)
returns table(verifier text,nonce text) language sql set search_path='' as $$
 update public.v4_telegram_login_challenges c set claimed_at=now()
 where c.actor=p_actor and c.session_id=p_session and c.state=p_state and c.expires_at>now() and c.claimed_at is null
 returning c.verifier,c.nonce;
$$;
create function public.v4_telegram_login_finish(p_actor uuid,p_session uuid,p_state text,p_id text,p_subject text,p_username text,p_name text)
returns boolean language plpgsql set search_path='' as $$
begin
 delete from public.v4_telegram_login_challenges where actor=p_actor and session_id=p_session and state=p_state and expires_at>now() and claimed_at is not null;
 if not found then return false; end if;
 insert into public.v4_telegram_identities(session_id,actor,telegram_id,subject,username,display_name,expires_at)
 values(p_session,p_actor,p_id,p_subject,p_username,p_name,now()+interval '12 hours')
 on conflict(session_id) do update set actor=excluded.actor,telegram_id=excluded.telegram_id,subject=excluded.subject,username=excluded.username,display_name=excluded.display_name,verified_at=now(),expires_at=excluded.expires_at;
 return true;
end $$;
create function public.v4_telegram_login_logout(p_actor uuid,p_session uuid)
returns void language plpgsql set search_path='' as $$
begin
 delete from public.v4_telegram_login_challenges where actor=p_actor and session_id=p_session;
 delete from public.v4_telegram_identities where actor=p_actor and session_id=p_session;
end $$;
revoke all on function public.v4_telegram_login_start(uuid,uuid,text,text,text),public.v4_telegram_login_claim(uuid,uuid,text),public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text),public.v4_telegram_login_logout(uuid,uuid) from public,anon,authenticated;
grant execute on function public.v4_telegram_login_start(uuid,uuid,text,text,text),public.v4_telegram_login_claim(uuid,uuid,text),public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text),public.v4_telegram_login_logout(uuid,uuid) to service_role;
commit;
