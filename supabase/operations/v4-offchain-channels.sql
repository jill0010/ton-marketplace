begin;
-- Installed through the existing V4 operations SQL path. No public checkout.
create table public.v4_offchain_channels(
 chat_id text primary key check(chat_id ~ '^-[1-9][0-9]{0,19}$'),
 seller_telegram_id text not null check(seller_telegram_id ~ '^[1-9][0-9]{0,19}$'),
 username text not null check(username ~ '^[a-z0-9_]{1,32}$'),
 title text not null check(length(title)<=255),
 state text not null default 'draft' check(state in ('draft','listed','delisted','suspended')),
 price_nano bigint check(price_nano>0 and price_nano<=999999999999999999),
 payout_wallet text check(payout_wallet ~ '^0:[0-9a-f]{64}$'),
 checked_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 revision uuid not null default gen_random_uuid(),
 reason text,
 check(state<>'listed' or (price_nano is not null and payout_wallet is not null))
);
create index v4_offchain_seller_idx on public.v4_offchain_channels(seller_telegram_id,updated_at desc);
create index v4_offchain_observer_idx on public.v4_offchain_channels(checked_at) where state='listed';
create table public.v4_offchain_limits(telegram_id text primary key,last_request_at timestamptz not null);
alter table public.v4_offchain_channels enable row level security;
alter table public.v4_offchain_limits enable row level security;
revoke all on public.v4_offchain_channels,public.v4_offchain_limits from public,anon,authenticated;
grant select,insert,update on public.v4_offchain_channels,public.v4_offchain_limits to service_role;
create function public.v4_offchain_claim_request(p_id text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 insert into public.v4_offchain_limits values(p_id,clock_timestamp())
 on conflict(telegram_id) do update set last_request_at=excluded.last_request_at
 where v4_offchain_limits.last_request_at<=clock_timestamp()-interval '15 seconds';
 return found;
end $$;
create function public.v4_offchain_snapshot(p_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from
 (select chat_id,username,title,state,price_nano::text,payout_wallet,checked_at,reason
 from public.v4_offchain_channels where seller_telegram_id=p_id order by updated_at desc,chat_id limit 200)x
$$;
create function public.v4_offchain_save(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_rows jsonb,p_wallet text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; w text; total integer; additions integer;
begin
 -- Serialize seller mutations, and bind to the still-current Telegram identity.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41962));
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Telegram identity changed';end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Invalid rows';end if;
 if jsonb_array_length(p_rows) not between 1 and 10 then raise exception 'Invalid batch';end if;
 if exists(select 1 from jsonb_to_recordset(p_rows) as q(price_nano text) where q.price_nano is not null) then
  select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
  if w is null or w is distinct from p_wallet or w !~ '^0:[0-9a-f]{64}$' then raise exception 'Verified wallet required';end if;
 end if;
 select count(*) into total from public.v4_offchain_channels where seller_telegram_id=p_id;
 select count(*) into additions from jsonb_to_recordset(p_rows) as q(chat_id text) where not exists(select 1 from public.v4_offchain_channels c where c.chat_id=q.chat_id);
 if total+additions>200 then raise exception 'Asset limit';end if;
 for r in select * from jsonb_to_recordset(p_rows) as q(chat_id text,username text,title text,price_nano text) order by chat_id loop
  if r.price_nano is not null and r.price_nano !~ '^[1-9][0-9]{0,17}$' then raise exception 'Invalid price';end if;
  insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet)
  values(r.chat_id,p_id,r.username,coalesce(r.title,''),case when r.price_nano is null then 'draft' else 'listed' end,r.price_nano::bigint,case when r.price_nano is null then null else w end)
  on conflict(chat_id) do update set username=excluded.username,title=excluded.title,state=excluded.state,price_nano=excluded.price_nano,payout_wallet=excluded.payout_wallet,checked_at=clock_timestamp(),updated_at=clock_timestamp(),revision=gen_random_uuid(),reason=null
  where v4_offchain_channels.seller_telegram_id=p_id;
  if not found then raise exception 'Channel belongs to another recorded seller';end if;
 end loop;
 return public.v4_offchain_snapshot(p_id);
end $$;
create function public.v4_offchain_delist(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Telegram identity changed';end if;
 update public.v4_offchain_channels set state='delisted',reason='seller_delisted',revision=gen_random_uuid(),updated_at=clock_timestamp() where chat_id=p_chat and seller_telegram_id=p_id;
 if not found then raise exception 'Asset not found';end if;
 return public.v4_offchain_snapshot(p_id);
end $$;
-- Worker updates only the revision it actually observed. No automatic relisting.
create function public.v4_offchain_observe(p_chat text,p_revision uuid,p_result text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_result is null or p_result not in ('verified','bot_required','not_owner','username_changed','unavailable') then raise exception 'Invalid observation';end if;
 update public.v4_offchain_channels set
 state=case when p_result='verified' then 'listed' when p_result='unavailable' then 'suspended' else 'delisted' end,
 reason=case when p_result='verified' then null else p_result end,
 checked_at=clock_timestamp(),updated_at=clock_timestamp(),revision=gen_random_uuid()
 where chat_id=p_chat and revision=p_revision and state='listed';
 return found;
end $$;
revoke all on function public.v4_offchain_claim_request(text),public.v4_offchain_snapshot(text),public.v4_offchain_save(uuid,uuid,text,timestamptz,jsonb,text),public.v4_offchain_delist(uuid,uuid,text,timestamptz,text),public.v4_offchain_observe(text,uuid,text) from public,anon,authenticated;
grant execute on function public.v4_offchain_claim_request(text),public.v4_offchain_snapshot(text),public.v4_offchain_save(uuid,uuid,text,timestamptz,jsonb,text),public.v4_offchain_delist(uuid,uuid,text,timestamptz,text),public.v4_offchain_observe(text,uuid,text) to service_role;
commit;
