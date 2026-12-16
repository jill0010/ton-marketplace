begin;
alter table public.v4_offchain_channels add column if not exists chat_type text not null default 'channel';
alter table public.v4_offchain_channels add constraint v4_offchain_native_chat_type check(chat_type in ('channel','supergroup'));
-- Groups can be stored but cannot enter the existing channel-only listing/settlement path.
alter table public.v4_offchain_channels add constraint v4_offchain_group_draft_only check(chat_type='channel' or (state in ('draft','delisted') and price_nano is null and payout_wallet is null));
create or replace function public.v4_offchain_snapshot(p_id text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from
 (select chat_id,username,title,chat_type,state,price_nano::text,payout_wallet,checked_at,reason
 from public.v4_offchain_channels where seller_telegram_id=p_id order by updated_at desc,chat_id limit 200)x
$$;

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
 'assets',coalesce((select jsonb_agg(jsonb_build_object('chat_id',c.chat_id,'username',c.username,'title',c.title,'chat_type',c.chat_type,'state',c.state,'price_nano',c.price_nano::text,'telegram_id',c.seller_telegram_id) order by c.updated_at desc,c.chat_id)
 from public.v4_offchain_channels c join private.v4_offchain_wallet_accounts a on a.telegram_id=c.seller_telegram_id
 where a.wallet_identity_id=w and (c.payout_wallet is null or c.payout_wallet=p_wallet)),'[]'::jsonb));
end
$fn$;


create or replace function public.v4_offchain_native_import_allowed(p_id text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from private.v4_offchain_wallet_accounts a join public.v4_telegram_identities t on t.telegram_id=a.telegram_id join private.wallet_identity_sessions s on s.auth_user_id=t.actor and s.wallet_identity_id=a.wallet_identity_id where a.telegram_id=p_id and t.expires_at>now() and s.proof_expires_at>now())
$fn$;
create or replace function public.v4_offchain_native_import(p_id text,p_chat text,p_type text,p_username text,p_title text)
returns text language plpgsql security invoker set search_path='' as $fn$
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,19}$' or p_username is null or p_username !~ '^[a-z0-9_]{1,32}$' or p_type is null or p_type not in ('channel','supergroup') or p_title is null or length(p_title)>255 then raise exception 'Invalid native asset';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id,41962));
 if not public.v4_offchain_native_import_allowed(p_id) then return 'not_linked';end if;
 if exists(select 1 from public.v4_offchain_channels where chat_id=p_chat) then
  if exists(select 1 from public.v4_offchain_channels where chat_id=p_chat and seller_telegram_id=p_id and chat_type=p_type) then return 'already_saved';end if;
  return 'conflict';
 end if;
 if (select count(*) from public.v4_offchain_channels where seller_telegram_id=p_id)>=200 then return 'limit';end if;
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,chat_type,state) values(p_chat,p_id,p_username,p_title,p_type,'draft') on conflict(chat_id) do nothing;
 if found then return 'imported';end if;
 return 'conflict';
end
$fn$;
revoke all on function public.v4_offchain_native_import_allowed(text),public.v4_offchain_native_import(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.v4_offchain_native_import_allowed(text),public.v4_offchain_native_import(text,text,text,text,text) to service_role;
commit;
