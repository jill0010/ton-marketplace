begin;
-- Private, durable account associations. No custody or payout authority.
create table if not exists private.v4_offchain_wallet_accounts(
 telegram_id text primary key check(telegram_id ~ '^[1-9][0-9]{0,19}$'),
 wallet_identity_id uuid not null references private.wallet_identities(id) on delete restrict,
 username text, display_name text,
 linked_at timestamptz not null default clock_timestamp(),
 last_verified_at timestamptz not null
);
create index if not exists v4_offchain_wallet_accounts_wallet_idx on private.v4_offchain_wallet_accounts(wallet_identity_id);
alter table private.v4_offchain_wallet_accounts enable row level security;
revoke all on private.v4_offchain_wallet_accounts from public,anon,authenticated;
grant select,insert,update on private.v4_offchain_wallet_accounts to service_role;

-- Bind to the currently verified wallet and Telegram session inside one transaction.
-- Lock both records so a simultaneous identity switch cannot change the target.
create or replace function public.v4_offchain_link_account(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_wallet text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare w uuid; tg public.v4_telegram_identities%rowtype;
begin
 select i.id into w from private.wallet_identity_sessions s join private.wallet_identities i on i.id=s.wallet_identity_id
 where s.auth_user_id=p_actor and i.network='-239' and i.raw_address=p_wallet and s.proof_expires_at>clock_timestamp() for update of s;
 if w is null then raise exception 'Verified wallet required'; end if;
 select * into tg from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id
 and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Telegram identity changed'; end if;
 insert into private.v4_offchain_wallet_accounts(telegram_id,wallet_identity_id,username,display_name,last_verified_at)
 values(tg.telegram_id,w,tg.username,tg.display_name,tg.verified_at)
 on conflict(telegram_id) do update set username=excluded.username,display_name=excluded.display_name,last_verified_at=greatest(v4_offchain_wallet_accounts.last_verified_at,excluded.last_verified_at)
 where v4_offchain_wallet_accounts.wallet_identity_id=excluded.wallet_identity_id;
 return found;
end
$fn$;

create or replace function public.v4_offchain_wallet_assets(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_wallet text)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare w uuid;
begin
 select i.id into w from private.wallet_identity_sessions s join private.wallet_identities i on i.id=s.wallet_identity_id
 where s.auth_user_id=p_actor and i.network='-239' and i.raw_address=p_wallet and s.proof_expires_at>clock_timestamp() for update of s;
 if w is null then raise exception 'Verified wallet required'; end if;
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id
 and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Telegram identity changed'; end if;
 return jsonb_build_object('wallet',p_wallet,'current_telegram_id',p_id,
 'accounts',coalesce((select jsonb_agg(jsonb_build_object('telegram_id',a.telegram_id,'username',a.username,'display_name',a.display_name) order by a.linked_at,a.telegram_id) from private.v4_offchain_wallet_accounts a where a.wallet_identity_id=w),'[]'::jsonb),
 'assets',coalesce((select jsonb_agg(jsonb_build_object('chat_id',c.chat_id,'username',c.username,'title',c.title,'state',c.state,'price_nano',c.price_nano::text,'telegram_id',c.seller_telegram_id) order by c.updated_at desc,c.chat_id)
 from public.v4_offchain_channels c join private.v4_offchain_wallet_accounts a on a.telegram_id=c.seller_telegram_id
 where a.wallet_identity_id=w and (c.payout_wallet is null or c.payout_wallet=p_wallet)),'[]'::jsonb));
end
$fn$;

-- New saves associate the actual verified identity atomically. Do not let the
-- legacy draft/upsert path clear or replace an existing recorded payout wallet.
create or replace function public.v4_offchain_save_linked(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_rows jsonb,p_wallet text)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare existing record;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_id,41962));
 if not public.v4_offchain_link_account(p_actor,p_session,p_id,p_verified_at,p_wallet) then
  raise exception 'Telegram account already linked';
 end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Invalid rows';end if;
 if jsonb_array_length(p_rows) not between 1 and 10 then raise exception 'Invalid batch';end if;
 -- Lock the same existing rows that the legacy RPC can update. A rejected
 -- batch also rolls back the newly created association in this transaction.
 for existing in select c.payout_wallet,c.state,q.price_nano
  from public.v4_offchain_channels c
  join jsonb_to_recordset(p_rows) as q(chat_id text,price_nano text) on q.chat_id=c.chat_id
  where c.seller_telegram_id=p_id order by c.chat_id for update of c
 loop
  if existing.payout_wallet is not null and existing.payout_wallet is distinct from p_wallet then
   raise exception 'OFFCHAIN_EXISTING_PAYOUT_MISMATCH';
  end if;
  if existing.price_nano is null and (existing.payout_wallet is not null or existing.state in ('listed','suspended')) then
   raise exception 'OFFCHAIN_EXISTING_LISTING_DRAFT';
  end if;
 end loop;
 return public.v4_offchain_save(p_actor,p_session,p_id,p_verified_at,p_rows,p_wallet);
end
$fn$;
revoke all on function public.v4_offchain_link_account(uuid,uuid,text,timestamptz,text),public.v4_offchain_wallet_assets(uuid,uuid,text,timestamptz,text),public.v4_offchain_save_linked(uuid,uuid,text,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.v4_offchain_link_account(uuid,uuid,text,timestamptz,text),public.v4_offchain_wallet_assets(uuid,uuid,text,timestamptz,text),public.v4_offchain_save_linked(uuid,uuid,text,timestamptz,jsonb,text) to service_role;
commit;
