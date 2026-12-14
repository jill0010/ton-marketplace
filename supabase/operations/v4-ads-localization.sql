begin;
set local lock_timeout='10s';
alter table public.ads_campaigns add column if not exists delivery_daily_impressions integer check(delivery_daily_impressions between 1 and 10000000);
create or replace function public.ads_set_delivery(p_actor uuid,p_id uuid,p_pin text,p_interval integer,p_reason text,p_daily_impressions integer)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if (p_daily_impressions is not null and p_daily_impressions not between 1 and 10000000) or p_actor is null or p_id is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 or (p_pin is not null and p_pin not in ('L1','R1','L2','R2','L3','R3','L4','R4','L5','R5','L6','R6','mobile')) or (p_interval is not null and p_interval not between 20 and 120) then raise exception 'Invalid delivery policy'; end if;
 perform pg_advisory_xact_lock(20261215,4402);
 if p_pin is not null and exists(select 1 from public.ads_campaigns where delivery_pin=p_pin and id<>p_id) then raise exception 'Position already assigned'; end if;
 update public.ads_campaigns set delivery_pin=p_pin,delivery_interval=p_interval,delivery_daily_impressions=p_daily_impressions where id=p_id and mode='cpc' and (placement='shared' or p_pin is null or placement=p_pin);
 if not found then raise exception 'Campaign unavailable or position incompatible'; end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'campaign-delivery',p_id::text,jsonb_build_object('pin',p_pin,'interval',p_interval,'daily_impressions',p_daily_impressions,'reason',trim(p_reason)));
 return true;
end $$;
create or replace function public.ads_delivery_metadata(p_ids uuid[],p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'anonymous_cpc_enabled',c.anonymous_cpc_enabled,'delivery_pin',c.delivery_pin,'delivery_interval',c.delivery_interval,'delivery_daily_impressions',c.delivery_daily_impressions,'delivery_available',c.delivery_daily_impressions is null or (select coalesce(sum(d.impressions),0) from public.ads_daily_stats d where d.campaign_id=c.id and d.day=(now() at time zone 'UTC')::date)<c.delivery_daily_impressions,'ctr',case when s.impressions>=20 then least(1,s.clicks/s.impressions) else null end)),'[]'::jsonb)
 from public.ads_campaigns c left join lateral (select coalesce(sum(d.impressions),0)::numeric impressions,coalesce(sum(d.valid_clicks),0)::numeric clicks from public.ads_daily_stats d where d.campaign_id=c.id and d.language=p_language and d.day>=(now() at time zone 'UTC')::date-6)s on true
 where c.id=any(p_ids) and c.mode='cpc' and c.status='approved';
$$;
create or replace function public.ads_confirm_view(p_receipt uuid,p_viewer text,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;cap integer;
begin
 select * into r from public.ads_view_receipts where id=p_receipt and viewer_wallet is not distinct from p_viewer and viewer_actor=p_actor for update;
 if not found or r.issued_at<now()-interval '5 minutes' or r.issued_at>now()-interval '1 second' or r.clicked_at is not null or r.rejected_at is not null then return false;end if;
 if r.visible_at is not null then return true;end if;
 select delivery_daily_impressions into cap from public.ads_campaigns where id=r.campaign_id for update;
 if cap is not null and (select coalesce(sum(d.impressions),0) from public.ads_daily_stats d where d.campaign_id=r.campaign_id and d.day=(now() at time zone 'UTC')::date)>=cap then return false;end if;
 if public.ads_cpc_price(r.campaign_id,r.language,r.placement)<>r.price_nano then return false;end if;
 update public.ads_view_receipts set visible_at=now() where id=r.id;
 insert into public.ads_daily_stats(campaign_id,day,language,device,impressions) values(r.campaign_id,(now() at time zone 'UTC')::date,r.language,r.device,1)
 on conflict(campaign_id,day,language,device) do update set impressions=ads_daily_stats.impressions+1;
 return true;
end $$;
revoke all on function public.ads_set_delivery(uuid,uuid,text,integer,text,integer) from public,anon,authenticated;
grant execute on function public.ads_set_delivery(uuid,uuid,text,integer,text,integer) to service_role;
-- Batch only exact-source, approved cache; optional legacy translation subsystem can be absent.
create or replace function public.ads_reviewed_copy(p_ids uuid[],p_lang text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if p_lang not in ('en','zh','zh-TW','ru','ar','ja','fr','es') or coalesce(cardinality(p_ids),0)>200 then return '[]'::jsonb;end if;
 if to_regprocedure('public.v4_reviewed_campaign_translation(uuid,text)') is null then return '[]'::jsonb;end if;
 execute 'select coalesce(jsonb_agg(jsonb_build_object(''id'',c.id,''source_title'',c.title,''source_description'',c.description,''copy'',public.v4_reviewed_campaign_translation(c.id,$2))),''[]''::jsonb) from public.ads_campaigns c where c.id=any($1) and c.status in (''pending'',''approved'')' into result using p_ids,p_lang;
 return result;
end $$;
-- Queue from the existing worker, not from public display requests. Never send unapproved ads automatically.
create or replace function public.ads_queue_reviewed_copy()
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if to_regclass('v4_ops_private.translation_jobs') is null or to_regclass('v4_ops_private.translation_policy') is null then return 0;end if;
 execute $q$
 insert into v4_ops_private.translation_jobs(campaign_id,source_version,source_title,source_description,lang,state)
 select c.id,c.moderation_version,c.title,c.description,l.lang,case when v4_ops_private.machine_safe(c.title) and v4_ops_private.machine_safe(c.description) then 'queued' else 'manual' end
 from public.ads_campaigns c cross join lateral (select distinct unnest(c.languages||array['zh']::text[]) as lang) l
 where c.status='approved' and exists(select 1 from v4_ops_private.translation_policy where singleton and enabled)
 and not exists(select 1 from v4_ops_private.translation_jobs j where j.campaign_id=c.id and j.source_version=c.moderation_version and j.source_title=c.title and j.source_description=c.description and j.lang=l.lang and j.glossary_version=1)
 order by c.created_at,c.id,l.lang limit 50
 on conflict(campaign_id,source_version,source_title,source_description,lang,glossary_version) do nothing
 $q$;
 get diagnostics n=row_count;return n;
end $$;
revoke all on function public.ads_reviewed_copy(uuid[],text),public.ads_queue_reviewed_copy() from public,anon,authenticated;
grant execute on function public.ads_reviewed_copy(uuid[],text),public.ads_queue_reviewed_copy() to service_role;
commit;
