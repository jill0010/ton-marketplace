-- REVIEW ONLY. Disposable integrated CI. No production migration or real asset proof.
begin;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
end $guard$;
-- Verify the exact final source bodies, including native/group replacements.
-- This prevents restoring an older channel-only implementation.
do $source_check$ begin
 if (select prosrc from pg_proc where oid=to_regprocedure('public.v4_offchain_link_account(uuid,uuid,text,timestamptz,text)')) is distinct from $original$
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
$original$ then raise exception 'integrated source drift: v4_offchain_link_account';end if;
 if (select prosrc from pg_proc where oid=to_regprocedure('public.v4_offchain_wallet_assets(uuid,uuid,text,timestamptz,text)')) is distinct from $original$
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
 'assets',coalesce((select jsonb_agg(jsonb_build_object('chat_id',c.chat_id,'username',c.username,'title',c.title,'chat_type',c.chat_type,'state',c.state,'price_nano',c.price_nano::text,'telegram_id',c.seller_telegram_id) order by c.updated_at desc,c.chat_id)
 from public.v4_offchain_channels c join private.v4_offchain_wallet_accounts a on a.telegram_id=c.seller_telegram_id
 where a.wallet_identity_id=w and (c.payout_wallet is null or c.payout_wallet=p_wallet)),'[]'::jsonb));
end
$original$ then raise exception 'integrated source drift: v4_offchain_wallet_assets';end if;
 if (select prosrc from pg_proc where oid=to_regprocedure('public.v4_offchain_save_linked(uuid,uuid,text,timestamptz,jsonb,text)')) is distinct from $original$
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
$original$ then raise exception 'integrated source drift: v4_offchain_save_linked';end if;
 if (select prosrc from pg_proc where oid=to_regprocedure('public.v4_offchain_save(uuid,uuid,text,timestamptz,jsonb,text)')) is distinct from $original$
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
 for r in select * from jsonb_to_recordset(p_rows) as q(chat_id text,username text,title text,price_nano text,chat_type text) order by chat_id loop
  if coalesce(r.chat_type,'channel') not in ('channel','supergroup') then raise exception 'Invalid asset type';end if;
  if r.price_nano is not null and r.price_nano !~ '^[1-9][0-9]{0,17}$' then raise exception 'Invalid price';end if;
  insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet,chat_type)
  values(r.chat_id,p_id,r.username,coalesce(r.title,''),case when r.price_nano is null then 'draft' else 'listed' end,r.price_nano::bigint,case when r.price_nano is null then null else w end,coalesce(r.chat_type,'channel'))
  on conflict(chat_id) do update set username=excluded.username,title=excluded.title,state=excluded.state,price_nano=excluded.price_nano,payout_wallet=excluded.payout_wallet,checked_at=clock_timestamp(),updated_at=clock_timestamp(),revision=gen_random_uuid(),reason=null
  where v4_offchain_channels.seller_telegram_id=p_id and v4_offchain_channels.chat_type=excluded.chat_type;
  if not found then raise exception 'Channel belongs to another recorded seller';end if;
 end loop;
 return public.v4_offchain_snapshot(p_id);
end $original$ then raise exception 'integrated source drift: v4_offchain_save';end if;
 if (select prosrc from pg_proc where oid=to_regprocedure('public.v4_offchain_delist(uuid,uuid,text,timestamptz,text)')) is distinct from $original$
begin
 perform 1 from public.v4_telegram_identities where actor=p_actor and session_id=p_session and telegram_id=p_id and verified_at=p_verified_at and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Telegram identity changed';end if;
 update public.v4_offchain_channels set state='delisted',reason='seller_delisted',revision=gen_random_uuid(),updated_at=clock_timestamp() where chat_id=p_chat and seller_telegram_id=p_id;
 if not found then raise exception 'Asset not found';end if;
 return public.v4_offchain_snapshot(p_id);
end $original$ then raise exception 'integrated source drift: v4_offchain_delist';end if;
end $source_check$;
-- Exact identity projection, only fields already persisted by account association.
grant select(display_name) on public.v4_telegram_identities to r5_native_owner;
create function v4_channel_admin_private.r5_business_account_profile(a uuid,s uuid,i text,r timestamptz)
returns table(username text,display_name text) language plpgsql volatile security definer set search_path='' as $fn$
begin
 if not v4_channel_admin_private.r5_business_identity_live(a,s,i,r) then return;end if;
 return query select t.username,t.display_name from public.v4_telegram_identities t
 where t.actor=a and t.session_id=s and t.telegram_id=i and t.verified_at=r and t.expires_at>clock_timestamp();
end $fn$;
alter function v4_channel_admin_private.r5_business_account_profile(uuid,uuid,text,timestamptz) owner to r5_native_owner;
revoke all on function v4_channel_admin_private.r5_business_account_profile(uuid,uuid,text,timestamptz) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.r5_business_account_profile(uuid,uuid,text,timestamptz) to service_role;

-- supabase/operations/v4-offchain-wallet-accounts.sql blob 0a142ce98021c35ffcb0c12fc7c56b383936e7a0
create or replace function public.v4_offchain_link_account(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_wallet text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare w uuid; u text; d text; linked boolean;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41962));
 select i.id into w from private.wallet_identity_sessions s join private.wallet_identities i on i.id=s.wallet_identity_id
 where s.auth_user_id=p_actor and i.network='-239' and i.raw_address=p_wallet and s.proof_expires_at>clock_timestamp() for update of s;
 if w is null then raise exception 'Verified wallet required'; end if;
 select p.username,p.display_name into u,d from v4_channel_admin_private.r5_business_account_profile(p_actor,p_session,p_id,p_verified_at) p;
 if not found then raise exception 'Telegram identity changed' using errcode='42501'; end if;
 if not exists(select 1 from private.wallet_identity_sessions s join private.wallet_identities i on i.id=s.wallet_identity_id where s.auth_user_id=p_actor and s.wallet_identity_id=w and i.network='-239' and i.raw_address=p_wallet and s.proof_expires_at>clock_timestamp()) then raise exception 'Verified wallet required';end if;
 insert into private.v4_offchain_wallet_accounts(telegram_id,wallet_identity_id,username,display_name,last_verified_at)
 values(p_id,w,u,d,p_verified_at)
 on conflict(telegram_id) do update set username=excluded.username,display_name=excluded.display_name,last_verified_at=greatest(v4_offchain_wallet_accounts.last_verified_at,excluded.last_verified_at)
 where v4_offchain_wallet_accounts.wallet_identity_id=excluded.wallet_identity_id;
 linked:=found;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 if not exists(select 1 from private.wallet_identity_sessions s join private.wallet_identities i on i.id=s.wallet_identity_id where s.auth_user_id=p_actor and s.wallet_identity_id=w and i.network='-239' and i.raw_address=p_wallet and s.proof_expires_at>clock_timestamp()) then raise exception 'Verified wallet required';end if;
 return linked;
end
$fn$;

-- supabase/operations/v4-offchain-native-import.sql blob 7711a15ec585ccdf6efa6f7c5b8b9b4593c7679c
create or replace function public.v4_offchain_wallet_assets(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_wallet text)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare w uuid;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 select i.id into w from private.wallet_identity_sessions s join private.wallet_identities i on i.id=s.wallet_identity_id
 where s.auth_user_id=p_actor and i.network='-239' and i.raw_address=p_wallet and s.proof_expires_at>clock_timestamp() for update of s;
 if w is null then raise exception 'Verified wallet required'; end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 if not exists(select 1 from private.wallet_identity_sessions s join private.wallet_identities i on i.id=s.wallet_identity_id where s.auth_user_id=p_actor and s.wallet_identity_id=w and i.network='-239' and i.raw_address=p_wallet and s.proof_expires_at>clock_timestamp()) then raise exception 'Verified wallet required';end if;
 return jsonb_build_object('wallet',p_wallet,'current_telegram_id',p_id,
 'accounts',coalesce((select jsonb_agg(jsonb_build_object('telegram_id',a.telegram_id,'username',a.username,'display_name',a.display_name) order by a.linked_at,a.telegram_id) from private.v4_offchain_wallet_accounts a where a.wallet_identity_id=w),'[]'::jsonb),
 'assets',coalesce((select jsonb_agg(jsonb_build_object('chat_id',c.chat_id,'username',c.username,'title',c.title,'chat_type',c.chat_type,'state',c.state,'price_nano',c.price_nano::text,'telegram_id',c.seller_telegram_id) order by c.updated_at desc,c.chat_id)
 from public.v4_offchain_channels c join private.v4_offchain_wallet_accounts a on a.telegram_id=c.seller_telegram_id
 where a.wallet_identity_id=w and (c.payout_wallet is null or c.payout_wallet=p_wallet)),'[]'::jsonb));
end
$fn$;

-- supabase/operations/v4-offchain-wallet-accounts.sql blob 0a142ce98021c35ffcb0c12fc7c56b383936e7a0
create or replace function public.v4_offchain_save_linked(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_rows jsonb,p_wallet text)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare existing record;
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41962));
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
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 return public.v4_offchain_save(p_actor,p_session,p_id,p_verified_at,p_rows,p_wallet);
end
$fn$;

-- supabase/operations/v4-offchain-group-trade.sql blob 495c29d6177af4c94edf7545f797ed1819ae0fd2
create or replace function public.v4_offchain_save(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_rows jsonb,p_wallet text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r record; w text; total integer; additions integer; prior_wallet text; prior_state text;
begin
 -- Native identity lock before seller/object locks.
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41962));
 if p_rows is null or jsonb_typeof(p_rows)<>'array' then raise exception 'Invalid rows';end if;
 if jsonb_array_length(p_rows) not between 1 and 10 then raise exception 'Invalid batch';end if;
 if exists(select 1 from jsonb_to_recordset(p_rows) as q(price_nano text) where q.price_nano is not null) then
  select wallet_address into w from public.get_current_ton_wallet_identity(p_actor) where network='-239' and proof_expires_at>clock_timestamp();
  if w is null or w is distinct from p_wallet or w !~ '^0:[0-9a-f]{64}$' then raise exception 'Verified wallet required';end if;
 end if;
 select count(*) into total from public.v4_offchain_channels where seller_telegram_id=p_id;
 select count(*) into additions from jsonb_to_recordset(p_rows) as q(chat_id text) where not exists(select 1 from public.v4_offchain_channels c where c.chat_id=q.chat_id);
 if total+additions>200 then raise exception 'Asset limit';end if;
 for r in select * from jsonb_to_recordset(p_rows) as q(chat_id text,username text,title text,price_nano text,chat_type text) order by chat_id loop
  if coalesce(r.chat_type,'channel') not in ('channel','supergroup') then raise exception 'Invalid asset type';end if;
  if r.price_nano is not null and r.price_nano !~ '^[1-9][0-9]{0,17}$' then raise exception 'Invalid price';end if;
  -- The direct legacy save must not bypass save_linked's payout/draft protection.
  select c.payout_wallet,c.state into prior_wallet,prior_state from public.v4_offchain_channels c
   where c.chat_id=r.chat_id and c.seller_telegram_id=p_id for update;
  if found then
   if prior_wallet is not null and prior_wallet is distinct from p_wallet then raise exception 'OFFCHAIN_EXISTING_PAYOUT_MISMATCH';end if;
   if r.price_nano is null and (prior_wallet is not null or prior_state in ('listed','suspended')) then raise exception 'OFFCHAIN_EXISTING_LISTING_DRAFT';end if;
  end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
  insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,state,price_nano,payout_wallet,chat_type)
  values(r.chat_id,p_id,r.username,coalesce(r.title,''),case when r.price_nano is null then 'draft' else 'listed' end,r.price_nano::bigint,case when r.price_nano is null then null else w end,coalesce(r.chat_type,'channel'))
  on conflict(chat_id) do update set username=excluded.username,title=excluded.title,state=excluded.state,price_nano=excluded.price_nano,payout_wallet=excluded.payout_wallet,checked_at=clock_timestamp(),updated_at=clock_timestamp(),revision=gen_random_uuid(),reason=null
  where v4_offchain_channels.seller_telegram_id=p_id and v4_offchain_channels.chat_type=excluded.chat_type
    and (v4_offchain_channels.payout_wallet is null or v4_offchain_channels.payout_wallet=p_wallet)
    and (excluded.price_nano is not null or (v4_offchain_channels.payout_wallet is null and v4_offchain_channels.state not in ('listed','suspended')));
  if not found then raise exception 'Channel belongs to another recorded seller';end if;
 end loop;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 return public.v4_offchain_snapshot(p_id);
end $$;

-- supabase/operations/v4-offchain-channels.sql blob 3227e3b47b8a3087b8d45d465c21d08c142b8485
create or replace function public.v4_offchain_delist(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_chat text)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41962));
 perform 1 from public.v4_offchain_channels where chat_id=p_chat and seller_telegram_id=p_id for update;
 if not found then raise exception 'Asset not found';end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 update public.v4_offchain_channels set state='delisted',reason='seller_delisted',revision=gen_random_uuid(),updated_at=clock_timestamp() where chat_id=p_chat and seller_telegram_id=p_id;
 if not found then raise exception 'Asset not found';end if;
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then raise exception 'Telegram identity changed' using errcode='42501';end if;
 return public.v4_offchain_snapshot(p_id);
end $$;

commit;
