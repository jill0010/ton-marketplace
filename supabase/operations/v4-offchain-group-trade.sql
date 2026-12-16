begin;
-- Default closed; existing financial permissions remain unchanged.
create table private.v4_offchain_group_trade_policy(singleton boolean primary key default true check(singleton),enabled boolean not null default false);
alter table private.v4_offchain_group_trade_policy enable row level security;
revoke all on private.v4_offchain_group_trade_policy from public,anon,authenticated,service_role;
grant select on private.v4_offchain_group_trade_policy to service_role;
insert into private.v4_offchain_group_trade_policy(singleton,enabled) values(true,false);
create function private.v4_offchain_group_admin_ready()
returns boolean language sql stable security invoker set search_path='' as $fn$
 select to_regprocedure('v4_channel_admin_private.minimum_price()') is not null
  and to_regprocedure('v4_channel_admin_private.blocked(text,text,text)') is not null
  and to_regclass('v4_channel_admin_private.trade_policy') is not null
  and to_regprocedure('public.v4_channel_timeout_cancel(uuid)') is not null
  and to_regprocedure('public.v4_channel_v2_enroll(uuid,text)') is not null
  and exists(select 1 from pg_proc p where p.oid=to_regprocedure('public.v4_offchain_catalog(text,integer)') and strpos(p.prosrc,'v4_offchain_group_trade_enabled')>0 and strpos(p.prosrc,'minimum_price')>0)
$fn$;
revoke all on function private.v4_offchain_group_admin_ready() from public,anon,authenticated;
grant execute on function private.v4_offchain_group_admin_ready() to service_role;
create function public.v4_offchain_group_trade_enabled()
returns boolean language sql stable security invoker set search_path='' as $fn$
 select coalesce((select enabled from private.v4_offchain_group_trade_policy where singleton),false) and private.v4_offchain_group_admin_ready()
$fn$;
revoke all on function public.v4_offchain_group_trade_enabled() from public,anon,authenticated;
grant execute on function public.v4_offchain_group_trade_enabled() to service_role;
-- Asset type is immutable; historical price and payout remain on suspension.
create function public.v4_offchain_guard_group_listing()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 if tg_op='UPDATE' then
  if new.chat_type is distinct from old.chat_type or new.chat_id is distinct from old.chat_id then raise exception 'Asset identity immutable';end if;
 end if;
 if new.chat_type='supergroup' and new.state='listed' and not public.v4_offchain_group_trade_enabled() then raise exception 'Group trade not released';end if;
 return new;
end $fn$;
create trigger v4_offchain_guard_group_listing before insert or update on public.v4_offchain_channels for each row execute function public.v4_offchain_guard_group_listing();
create function public.v4_offchain_guard_group_intake()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 if exists(select 1 from public.v4_offchain_channels where chat_id=new.chat_id and chat_type='supergroup') and not public.v4_offchain_group_trade_enabled() then raise exception 'Group trade not released';end if;
 return new;
end $fn$;
create trigger v4_offchain_guard_group_order before insert on public.v4_offchain_orders for each row execute function public.v4_offchain_guard_group_intake();
create trigger v4_offchain_guard_group_pilot before insert on public.v4_offchain_testnet_pilot for each row execute function public.v4_offchain_guard_group_intake();
-- Policy closure hides the catalog and suspends listings. Existing funded
-- orders keep their original delivery/review and settlement controls.
create function private.v4_offchain_group_policy_close()
returns trigger language plpgsql security invoker set search_path='' as $fn$
begin
 if new.enabled and not private.v4_offchain_group_admin_ready() then raise exception 'Group administrator controls not installed';end if;
 if old.enabled and not new.enabled then
  update public.v4_offchain_channels set state='suspended',reason='group_policy_disabled',revision=gen_random_uuid(),updated_at=clock_timestamp()
   where chat_type='supergroup' and state='listed';
 end if;
 return new;
end $fn$;
create trigger v4_offchain_group_policy_close after update on private.v4_offchain_group_trade_policy for each row execute function private.v4_offchain_group_policy_close();
revoke all on function public.v4_offchain_guard_group_listing(),public.v4_offchain_guard_group_intake(),private.v4_offchain_group_policy_close() from public,anon,authenticated;
grant execute on function public.v4_offchain_guard_group_listing(),public.v4_offchain_guard_group_intake() to service_role;
alter table public.v4_offchain_channels drop constraint v4_offchain_group_draft_only;
create or replace function public.v4_offchain_save(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_rows jsonb,p_wallet text)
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
end $$;
-- Production may still use the legacy channel-only directory. Never introduce
-- calls to absent admin functions or silently remove installed admin checks.
do $install$
begin
 if to_regnamespace('v4_channel_admin_private') is null then
  execute $catalog$create or replace function public.v4_offchain_catalog(p_chat text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select c.chat_id,c.username,c.title,c.chat_type,c.price_nano::text as price_nano,c.checked_at,
 exists(select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state='reserved' and o.expires_at>now()) as reserved
 from public.v4_offchain_channels c
 where c.chat_type='channel' and c.state='listed' and c.checked_at>now()-interval '3 minutes'
 and (p_chat is null or c.chat_id=p_chat)
 order by c.chat_id limit 50 offset greatest(0,least(coalesce(p_offset,0),10000)))x
$fn$;$catalog$;
 elsif to_regprocedure('v4_channel_admin_private.minimum_price()') is not null
   and to_regprocedure('v4_channel_admin_private.blocked(text,text,text)') is not null then
  execute $catalog$create or replace function public.v4_offchain_catalog(p_chat text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb)
 from (select c.chat_id,c.username,c.title,c.chat_type,c.price_nano::text as price_nano,c.checked_at,
 (v4_channel_admin_private.blocked('checkout',c.chat_id,c.seller_telegram_id) or exists(select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state='reserved' and o.expires_at>now())) as reserved
 from public.v4_offchain_channels c
 where (c.chat_type='channel' or public.v4_offchain_group_trade_enabled()) and c.state='listed' and c.checked_at>now()-interval '3 minutes'
 and c.price_nano>=v4_channel_admin_private.minimum_price()
 and not v4_channel_admin_private.blocked(null,c.chat_id,c.seller_telegram_id)
 and (p_chat is null or c.chat_id=p_chat)
 order by c.chat_id limit 50 offset greatest(0,least(coalesce(p_offset,0),10000)))x
$fn$;$catalog$;
 else
  raise exception 'Partial channel admin schema; install reviewed controls first';
 end if;
end $install$;
create or replace function public.v4_offchain_delivery_due_for_pilot(p_order uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (
 select d.order_id,d.chat_id,d.revision,c.chat_type,o.username,o.seller_telegram_id,o.recipient_telegram_id
 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 join public.v4_offchain_channels c on c.chat_id=d.chat_id and o.chat_id=d.chat_id
 join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=d.chat_id
 where d.order_id=p_order and d.network_global_id=-3 and p.network_global_id=-3 and o.state='pilot_locked'
 and d.state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed')
 and (d.observed_at is null or d.observed_at<now()-interval '1 minute')
 and o.seller_telegram_id=p.seller_id and o.buyer_telegram_id=p.buyer_id and o.recipient_telegram_id=p.recipient_id
 ) x
$$;
create or replace function public.v4_offchain_delivery_due()
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from
 (select d.order_id,d.chat_id,d.revision,c.chat_type,o.username,o.seller_telegram_id,o.recipient_telegram_id
 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id
 join public.v4_offchain_channels c on c.chat_id=d.chat_id and o.chat_id=d.chat_id
 where d.state in ('awaiting_delivery','cancel_review','delivery_review','refund_review','disputed') and (d.observed_at is null or d.observed_at<now()-interval '1 minute')
 order by d.observed_at nulls first,d.order_id limit 4)x
$$;
create or replace function public.v4_offchain_testnet_offer(p_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (
 select p.chat_id,c.username,c.title,c.chat_type,p.recipient_username,p.price_nano::text as price_nano
 from public.v4_offchain_testnet_pilot p join public.v4_offchain_channels c using(chat_id)
 where (c.chat_type='channel' or public.v4_offchain_group_trade_enabled()) and p.buyer_id=p_id and p.order_id is null and c.state in ('draft','delisted') and c.seller_telegram_id=p.seller_id
 order by p.chat_id limit 10)x
$$;
commit;
