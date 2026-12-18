begin;
-- Separate signed root attestation; existing publications are not retroactively verified.
alter table v4_channel_admin_private.asset_manual_publication
 add column ownership_confirmed boolean not null default false;

create function v4_channel_admin_private.asset_manual_publish_verified(p_id uuid,p_price text,p_authorized boolean,p_ownership_verified boolean)
returns text language plpgsql security definer set search_path='' as $fn$
declare a uuid:=v4_channel_admin_private.require_operator_step();
 i v4_channel_admin_private.asset_intake%rowtype;
 prev v4_channel_admin_private.asset_manual_publication%rowtype;
 n numeric(19,0);
begin
 if p_authorized is distinct from true or p_ownership_verified is distinct from true or p_id is null or p_price is null or p_price !~ '^[0-9]{1,10}(\.[0-9]{1,9})?$' then
  raise exception 'Invalid manual publication';end if;
 n:=p_price::numeric*1000000000;
 if n<1 or n>1000000000000000000 then raise exception 'Invalid manual price';end if;
 select * into i from v4_channel_admin_private.asset_intake where id=p_id for update;
 if not found or i.withdrawn_at is not null then return 'unavailable';end if;
 if i.title ~ '[[:cntrl:]]' then raise exception 'Invalid public title';end if;
 if v4_channel_admin_private.manual_publication_conflict(i.username) then return 'conflict';end if;
 select * into prev from v4_channel_admin_private.asset_manual_publication where intake_id=p_id order by version desc limit 1;
 if found and prev.price_nano=n and prev.ownership_confirmed then return 'published';end if;
 insert into v4_channel_admin_private.asset_manual_publication(intake_id,version,price_nano,authorized_by,ownership_confirmed)
 values(p_id,coalesce(prev.version,0)+1,n,a,true);
 return 'published';
end $fn$;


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
   m.version as manual_version,trim_scale(m.price_nano/1000000000)::text as manual_price_gram,m.published_at as manual_published_at,coalesce(m.ownership_confirmed,false) as manual_ownership_confirmed,
   v4_channel_admin_private.manual_publication_conflict(i.username) as manual_conflict
  from v4_channel_admin_private.asset_intake i
  left join lateral(select a.version,a.price_nano,a.published_at,a.ownership_confirmed from v4_channel_admin_private.asset_manual_publication a
    where a.intake_id=i.id order by a.version desc limit 1)m on true
  where (p_type='all' or i.asset_type=p_type) and (q='' or strpos(lower(concat_ws(' ',i.username,i.title)),q)>0)
  order by i.created_at desc,i.id limit 31 offset p_offset
 ) x;
 return jsonb_build_object('items',result);
end $fn$;


create function public.v4_admin_offchain_manual_publish_verified(p_id uuid,p_price text,p_authorized boolean,p_ownership_verified boolean)
returns text language sql security invoker set search_path='' as $$select v4_channel_admin_private.asset_manual_publish_verified(p_id,p_price,p_authorized,p_ownership_verified)$$;
revoke all on function v4_channel_admin_private.asset_manual_publish_verified(uuid,text,boolean,boolean),public.v4_admin_offchain_manual_publish_verified(uuid,text,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.asset_manual_publish_verified(uuid,text,boolean,boolean),public.v4_admin_offchain_manual_publish_verified(uuid,text,boolean,boolean) to authenticated;

-- One public display projection; original customer eligibility is unchanged.
-- Never supply a synthetic chat_id or route manual records to customer checkout.
create function v4_channel_admin_private.unified_public_catalog(p_type text,p_query text,p_sort text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare q text:=lower(btrim(coalesce(p_query,''))); result jsonb;
begin
 if p_type is null or p_type not in ('all','channel','supergroup','bot') or length(q)>128
 or p_sort is null or p_sort not in ('recent','price_asc','price_desc') or p_offset is null or p_offset<0 or p_offset>10000 then raise exception 'Invalid query'; end if;
 with catalog as (
  select 'customer'::text as source,c.chat_id,c.username,c.title,c.chat_type as chat_type,c.price_nano::numeric as price_nano,c.checked_at,
   (v4_channel_admin_private.blocked('checkout',c.chat_id,c.seller_telegram_id) or exists(select 1 from public.v4_offchain_orders o where o.chat_id=c.chat_id and o.state='reserved' and o.expires_at>now())) as reserved,
   true as ownership_verified
  from public.v4_offchain_channels c
  where (c.chat_type='channel' or public.v4_offchain_group_trade_enabled()) and c.state='listed' and c.checked_at>now()-interval '3 minutes'
   and c.price_nano>=v4_channel_admin_private.minimum_price()
   and not v4_channel_admin_private.blocked(null,c.chat_id,c.seller_telegram_id)
  union all
  select 'manual'::text,null::text,i.username,i.title,i.asset_type,m.price_nano,m.published_at,false,m.ownership_confirmed
  from v4_channel_admin_private.asset_intake i
  cross join lateral(select a.price_nano,a.published_at,a.ownership_confirmed from v4_channel_admin_private.asset_manual_publication a where a.intake_id=i.id order by a.version desc limit 1)m
  where i.withdrawn_at is null and not v4_channel_admin_private.manual_publication_conflict(i.username)
 ), filtered as (
  select * from catalog where (p_type='all' or chat_type=p_type)
   and (q='' or strpos(lower(username),q)>0 or strpos(lower(title),q)>0)
 ), page as (
  select * from filtered order by case when p_sort='price_asc' then price_nano end asc,
   case when p_sort='price_desc' then price_nano end desc,checked_at desc,username,source,chat_id
   limit 50 offset p_offset
 )
 select jsonb_build_object('total',(select count(*) from catalog),'matched',(select count(*) from filtered),
  'items',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
   'source',source,'chat_id',chat_id,'username',username,'title',title,'chat_type',chat_type,'price_nano',price_nano::text,
   'checked_at',checked_at,'reserved',reserved,'ownership_verified',ownership_verified))
   order by case when p_sort='price_asc' then price_nano end asc,case when p_sort='price_desc' then price_nano end desc,checked_at desc,username,source,chat_id) from page),'[]'::jsonb))
 into result;
 return result;
end $fn$;
create function public.v4_offchain_unified_catalog(p_type text,p_query text,p_sort text,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$select v4_channel_admin_private.unified_public_catalog(p_type,p_query,p_sort,p_offset)$$;
revoke all on function v4_channel_admin_private.unified_public_catalog(text,text,text,integer),public.v4_offchain_unified_catalog(text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function v4_channel_admin_private.unified_public_catalog(text,text,text,integer),public.v4_offchain_unified_catalog(text,text,text,integer) to service_role;
commit;
