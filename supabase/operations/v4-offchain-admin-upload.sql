begin;
-- Root-only intake is not a catalog, custody record, or seller identity.
-- No writes to public.v4_offchain_channels, products, orders or release gates.
do $pre$ begin
 if to_regprocedure('v4_channel_admin_private.require_operator_step()') is null
 or to_regprocedure('public.v4_ops_legacy_root_access(boolean)') is null
 or to_regclass('public.v4_offchain_channels') is null then
  raise exception 'Existing signed-root channel administration must be installed first';
 end if;
end $pre$;
create table v4_channel_admin_private.asset_intake(
 id uuid primary key,
 asset_type text not null check(asset_type in ('channel','supergroup','bot')),
 username text not null check(username ~ '^[a-z0-9_]{1,32}$'),
 title text not null check(length(title)<=255),
 proposed_price_gram numeric(19,9) check(proposed_price_gram>0 and proposed_price_gram<=1000000000),
 created_by uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 withdrawn_by uuid,
 withdrawn_at timestamptz,
 check((withdrawn_by is null)=(withdrawn_at is null))
);
create unique index v4_admin_asset_intake_active_username on v4_channel_admin_private.asset_intake(username) where withdrawn_at is null;
create index v4_admin_asset_intake_recent on v4_channel_admin_private.asset_intake(created_at desc,id);
alter table v4_channel_admin_private.asset_intake enable row level security;
revoke all on v4_channel_admin_private.asset_intake from public,anon,authenticated,service_role;

create function v4_channel_admin_private.asset_intake_save(p_id uuid,p_type text,p_username text,p_title text,p_price text)
returns text language plpgsql security definer set search_path='' as $fn$
declare
 a uuid:=v4_channel_admin_private.require_operator_step();
 u text:=lower(btrim(p_username)); t text:=btrim(coalesce(p_title,''));
 price numeric(19,9); old v4_channel_admin_private.asset_intake%rowtype;
begin
 if p_id is null or p_type is null or p_type not in ('channel','supergroup','bot')
 or u is null or u !~ '^[a-z0-9_]{1,32}$' or length(t)>255 then raise exception 'Invalid registration input'; end if;
 if p_price is not null and p_price<>'' then
  if p_price !~ '^[0-9]{1,10}(\.[0-9]{1,9})?$' then raise exception 'Invalid proposed price';end if;
  price:=p_price::numeric;
  if price<=0 or price>1000000000 then raise exception 'Invalid proposed price';end if;
 end if;
 -- A global username reservation applies to active intake only, not to official
 -- Telegram ownership, an existing seller listing, or its sale lifecycle.
 insert into v4_channel_admin_private.asset_intake(id,asset_type,username,title,proposed_price_gram,created_by)
 values(p_id,p_type,u,t,price,a) on conflict do nothing;
 if found then return 'saved';end if;
 select * into old from v4_channel_admin_private.asset_intake where id=p_id;
 if found then
  if row(old.asset_type,old.username,old.title,old.proposed_price_gram,old.created_by) is distinct from row(p_type,u,t,price,a)
    or old.withdrawn_at is not null then raise exception 'Request conflict';end if;
  return 'saved';
 end if;
 return 'duplicate';
end $fn$;

create function v4_channel_admin_private.asset_intake_withdraw(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step();
begin
 if p_id is null then raise exception 'Invalid registration';end if;
 update v4_channel_admin_private.asset_intake set withdrawn_at=clock_timestamp(),withdrawn_by=a where id=p_id and withdrawn_at is null;
 if found then return true;end if;
 return exists(select 1 from v4_channel_admin_private.asset_intake where id=p_id and withdrawn_at is not null);
end $fn$;

create function v4_channel_admin_private.asset_intake_list(p_type text,p_query text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q text:=lower(btrim(coalesce(p_query,''))); result jsonb;
begin
 perform v4_channel_admin_private.require_admin();
 if p_type is null or p_type not in ('all','channel','supergroup','bot') or length(q)>128
 or p_offset is null or p_offset<0 or p_offset>1000000 then raise exception 'Invalid query';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result
 from (
  select i.id,i.asset_type,i.username,i.title,i.proposed_price_gram::text,i.created_at,i.withdrawn_at,
   -- A same-name record is a navigation hint only: a username can be reassigned.
   (select count(*)::integer from public.v4_offchain_channels c
     where i.asset_type in ('channel','supergroup') and c.chat_type=i.asset_type and c.username=i.username) as same_name_records
  from v4_channel_admin_private.asset_intake i
  where (p_type='all' or i.asset_type=p_type) and (q='' or strpos(lower(concat_ws(' ',i.username,i.title)),q)>0)
  order by i.created_at desc,i.id limit 31 offset p_offset
 ) x;
 return jsonb_build_object('items',result);
end $fn$;
-- Exposed RPCs are invokers. Only the private implementations elevate their
-- narrow table operations, after checking the existing verified root admission.
create function public.v4_admin_offchain_intake_save(p_id uuid,p_type text,p_username text,p_title text,p_price text)
returns text language sql security invoker set search_path='' as $$select v4_channel_admin_private.asset_intake_save(p_id,p_type,p_username,p_title,p_price)$$;
create function public.v4_admin_offchain_intake_withdraw(p_id uuid)
returns boolean language sql security invoker set search_path='' as $$select v4_channel_admin_private.asset_intake_withdraw(p_id)$$;
create function public.v4_admin_offchain_intake_list(p_type text,p_query text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$select v4_channel_admin_private.asset_intake_list(p_type,p_query,p_offset)$$;
revoke all on function
 v4_channel_admin_private.asset_intake_save(uuid,text,text,text,text),
 v4_channel_admin_private.asset_intake_withdraw(uuid),
 v4_channel_admin_private.asset_intake_list(text,text,integer),
 public.v4_admin_offchain_intake_save(uuid,text,text,text,text),
 public.v4_admin_offchain_intake_withdraw(uuid),
 public.v4_admin_offchain_intake_list(text,text,integer)
 from public,anon,authenticated,service_role;
grant execute on function
 v4_channel_admin_private.asset_intake_save(uuid,text,text,text,text),
 v4_channel_admin_private.asset_intake_withdraw(uuid),
 v4_channel_admin_private.asset_intake_list(text,text,integer),
 public.v4_admin_offchain_intake_save(uuid,text,text,text,text),
 public.v4_admin_offchain_intake_withdraw(uuid),
 public.v4_admin_offchain_intake_list(text,text,integer)
 to authenticated;
commit;
