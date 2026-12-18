begin;
-- Independent administrator manual-publication ledger. Never create a seller
-- identity, Telegram chat ID, NFT, purchase intent, order or trade permission.
create table v4_channel_admin_private.asset_manual_publication (
 intake_id uuid not null references v4_channel_admin_private.asset_intake(id),
 version integer not null check(version>0),
 price_nano numeric(19,0) not null check(price_nano between 1 and 1000000000000000000),
 authorized_by uuid not null,
 published_at timestamptz not null default clock_timestamp(),
 primary key(intake_id,version)
);
alter table v4_channel_admin_private.asset_manual_publication enable row level security;
revoke all on v4_channel_admin_private.asset_manual_publication from public,anon,authenticated,service_role;

-- Do not compete with a listed customer asset or an active customer order.
-- No attempt to infer control of either asset from a username match.
create function v4_channel_admin_private.manual_publication_conflict(p_username text)
returns boolean language sql stable security invoker set search_path='' as $fn$
 select exists(select 1 from v4_channel_admin_private.restrictions r where r.scope in ('listing','all_intake') and (r.expires_at is null or r.expires_at>now()))
 or exists(select 1 from public.v4_offchain_channels c
 where lower(c.username)=p_username and (c.state='listed' or v4_channel_admin_private.blocked('listing',c.chat_id,c.seller_telegram_id) or exists(
 select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state in ('reserved','pilot_locked'))))
$fn$;
revoke all on function v4_channel_admin_private.manual_publication_conflict(text) from public,anon,authenticated,service_role;

create function v4_channel_admin_private.asset_manual_publish(p_id uuid,p_price text,p_authorized boolean)
returns text language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step();
 i v4_channel_admin_private.asset_intake%rowtype;
 prev v4_channel_admin_private.asset_manual_publication%rowtype;
 n numeric(19,0);
begin
 if p_authorized is distinct from true or p_id is null or p_price is null or p_price !~ '^[0-9]{1,10}(\.[0-9]{1,9})?$' then
  raise exception 'Invalid manual publication';end if;
 n:=p_price::numeric*1000000000;
 if n<1 or n>1000000000000000000 then raise exception 'Invalid manual price';end if;
 select * into i from v4_channel_admin_private.asset_intake where id=p_id for update;
 if not found or i.withdrawn_at is not null then return 'unavailable';end if;
 if i.title ~ '[[:cntrl:]]' then raise exception 'Invalid public title';end if;
 if v4_channel_admin_private.manual_publication_conflict(i.username) then return 'conflict';end if;
 select * into prev from v4_channel_admin_private.asset_manual_publication where intake_id=p_id order by version desc limit 1;
 if found and prev.price_nano=n then return 'published';end if;
 insert into v4_channel_admin_private.asset_manual_publication(intake_id,version,price_nano,authorized_by)
 values(p_id,coalesce(prev.version,0)+1,n,a);
 return 'published';
end $fn$;

-- Preserve the already accepted intake RPC, add only a projection of the
-- root-authorized manual display record. Withdrawal continues to be final
-- for that intake and hides all its publication revisions.
create or replace function v4_channel_admin_private.asset_intake_list(p_type text,p_query text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q text:=lower(btrim(coalesce(p_query,''))); result jsonb;
begin
 perform v4_channel_admin_private.require_admin();
 if p_type is null or p_type not in ('all','channel','supergroup','bot') or length(q)>128
 or p_offset is null or p_offset<0 or p_offset>1000000 then raise exception 'Invalid query';end if;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result
 from (
  select i.id,i.asset_type,i.username,i.title,i.proposed_price_gram::text,i.created_at,i.withdrawn_at,
   (select count(*)::integer from public.v4_offchain_channels c
     where i.asset_type in ('channel','supergroup') and c.chat_type=i.asset_type and c.username=i.username) as same_name_records,
   m.version as manual_version,trim_scale(m.price_nano/1000000000)::text as manual_price_gram,m.published_at as manual_published_at,
   v4_channel_admin_private.manual_publication_conflict(i.username) as manual_conflict
  from v4_channel_admin_private.asset_intake i
  left join lateral(select a.version,a.price_nano,a.published_at from v4_channel_admin_private.asset_manual_publication a
    where a.intake_id=i.id order by a.version desc limit 1)m on true
  where (p_type='all' or i.asset_type=p_type) and (q='' or strpos(lower(concat_ws(' ',i.username,i.title)),q)>0)
  order by i.created_at desc,i.id limit 31 offset p_offset
 ) x;
 return jsonb_build_object('items',result);
end $fn$;

-- Separate display-only projection for existing catalog Edge gate. No ID
-- used by ordinary checkout, no verified/owner/private data, no purchase link.
create function v4_channel_admin_private.asset_manual_catalog(p_type text,p_query text,p_sort text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q text:=lower(btrim(coalesce(p_query,''))); result jsonb;
begin
 if p_type is null or p_type not in ('all','channel','supergroup','bot') or length(q)>128
 or p_sort is null or p_sort not in ('recent','price_asc','price_desc') or p_offset is null or p_offset<0 or p_offset>10000 then return '[]'::jsonb;end if;
 select coalesce(jsonb_agg(jsonb_build_object('username',r.username,'title',r.title,'asset_type',r.asset_type,'price_nano',r.price_nano::text)
 order by case when p_sort='price_asc' then r.price_nano end asc,case when p_sort='price_desc' then r.price_nano end desc,r.published_at desc,r.username),'[]'::jsonb)
 into result
 from (
  select i.username,i.title,i.asset_type,m.price_nano,m.published_at
  from v4_channel_admin_private.asset_intake i
  cross join lateral(select a.price_nano,a.published_at from v4_channel_admin_private.asset_manual_publication a where a.intake_id=i.id order by a.version desc limit 1)m
  where i.withdrawn_at is null and not v4_channel_admin_private.manual_publication_conflict(i.username)
   and (p_type='all' or p_type=i.asset_type) and (q='' or strpos(lower(concat_ws(' ',i.username,i.title)),q)>0)
  order by case when p_sort='price_asc' then m.price_nano end asc,case when p_sort='price_desc' then m.price_nano end desc,m.published_at desc,i.username
  limit 31 offset p_offset
 ) r;
 return result;
end $fn$;
create function public.v4_admin_offchain_manual_publish(p_id uuid,p_price text,p_authorized boolean)
returns text language sql security invoker set search_path='' as $$select v4_channel_admin_private.asset_manual_publish(p_id,p_price,p_authorized)$$;
create function public.v4_offchain_manual_catalog(p_type text,p_query text,p_sort text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$select v4_channel_admin_private.asset_manual_catalog(p_type,p_query,p_sort,p_offset)$$;
revoke all on function v4_channel_admin_private.asset_manual_publish(uuid,text,boolean),public.v4_admin_offchain_manual_publish(uuid,text,boolean),
 v4_channel_admin_private.asset_manual_catalog(text,text,text,integer),public.v4_offchain_manual_catalog(text,text,text,integer)
 from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.asset_manual_publish(uuid,text,boolean),public.v4_admin_offchain_manual_publish(uuid,text,boolean) to authenticated;
grant execute on function v4_channel_admin_private.asset_manual_catalog(text,text,text,integer),public.v4_offchain_manual_catalog(text,text,text,integer) to service_role;
commit;
