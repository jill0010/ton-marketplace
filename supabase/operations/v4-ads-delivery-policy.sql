begin;
set local lock_timeout='10s';
alter table public.ads_campaigns add column if not exists delivery_pin text check(delivery_pin in ('L1','R1','L2','R2','L3','R3','L4','R4','L5','R5','L6','R6','mobile')), add column if not exists delivery_interval integer check(delivery_interval between 20 and 120);
create or replace function public.ads_set_delivery(p_actor uuid,p_id uuid,p_pin text,p_interval integer,p_reason text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_actor is null or p_id is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 or (p_pin is not null and p_pin not in ('L1','R1','L2','R2','L3','R3','L4','R4','L5','R5','L6','R6','mobile')) or (p_interval is not null and p_interval not between 20 and 120) then raise exception 'Invalid delivery policy'; end if;
 perform pg_advisory_xact_lock(20261215,4402);
 if p_pin is not null and exists(select 1 from public.ads_campaigns where delivery_pin=p_pin and id<>p_id) then raise exception 'Position already assigned'; end if;
 update public.ads_campaigns set delivery_pin=p_pin,delivery_interval=p_interval where id=p_id and mode='cpc' and (placement='shared' or p_pin is null or placement=p_pin);
 if not found then raise exception 'Campaign unavailable or position incompatible'; end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'campaign-delivery',p_id::text,jsonb_build_object('pin',p_pin,'interval',p_interval,'reason',trim(p_reason)));
 return true;
end $$;
create or replace function public.ads_delivery_metadata(p_ids uuid[],p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'delivery_pin',c.delivery_pin,'delivery_interval',c.delivery_interval,'ctr',case when s.impressions>=20 then least(1,s.clicks/s.impressions) else null end)),'[]'::jsonb)
 from public.ads_campaigns c left join lateral (select coalesce(sum(d.impressions),0)::numeric impressions,coalesce(sum(d.valid_clicks),0)::numeric clicks from public.ads_daily_stats d where d.campaign_id=c.id and d.language=p_language and d.day>=(now() at time zone 'UTC')::date-6)s on true
 where c.id=any(p_ids) and c.mode='cpc' and c.status='approved';
$$;
revoke all on function public.ads_set_delivery(uuid,uuid,text,integer,text),public.ads_delivery_metadata(uuid[],text) from public,anon,authenticated;
grant execute on function public.ads_set_delivery(uuid,uuid,text,integer,text),public.ads_delivery_metadata(uuid[],text) to service_role;
commit;
