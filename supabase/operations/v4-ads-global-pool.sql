-- Expand display and receipt positions without changing balances or legacy bookings.
begin;
set local lock_timeout='10s';
alter table public.ads_view_receipts drop constraint ads_view_receipts_placement_check, add constraint ads_view_receipts_placement_check check(placement in ('L1','R1','L2','R2','L3','R3','L4','R4','L5','R5','L6','R6','mobile'));
alter table public.ads_official_content drop constraint ads_official_content_placement_check, add constraint ads_official_content_placement_check check(placement in ('hero','notice','L1','R1','L2','R2','L3','R3','L4','R4','L5','R5','L6','R6','mobile'));
create or replace function public.ads_cpc_price(p_campaign uuid,p_language text,p_placement text)
returns bigint language sql stable security invoker set search_path='' as $$
 select coalesce((
 select r.rate from public.ads_campaigns c join public.ads_accounts a on a.wallet_raw=c.wallet_raw
 join public.ads_billing_settings s on s.id=1 and s.enabled
 cross join lateral (select public.ads_media_rate(s,c.image_png,case when p_placement='mobile' then 'mobile' else 'desktop' end) as rate)r
 where c.id=p_campaign and c.mode='cpc' and c.status='approved' and c.cpc_enabled and not a.frozen
 and p_language=any(c.languages) and p_placement in ('L1','R1','L2','R2','L3','R3','L4','R4','L5','R5','L6','R6','mobile') and (c.placement='shared' or c.placement=p_placement)
 and r.rate>0 and r.rate<=(case when p_placement='mobile' then c.mobile_cap_nano else c.desktop_cap_nano end)
 and c.total_budget_nano >= r.rate+(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id)
 and c.daily_budget_nano >= r.rate+(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
 and a.paid_nano::numeric+a.gift_nano+(select coalesce(sum(remaining_nano),0) from public.ads_coupons where wallet_raw=c.wallet_raw and expires_at>now())>=r.rate
 and not exists(select 1 from public.ads_fixed_bookings b where b.placement=p_placement and p_language=any(b.languages) and b.starts_at<=now() and b.ends_at>now() and not exists(select 1 from public.ads_fixed_stops where booking_id=b.id))
 ),0);
$$;
create or replace function public.ads_cpc_display(p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.placement,x.sort_order),'[]'::jsonb) from (
 select c.id,slots.placement,'cpc'::text as kind,c.title,c.description,c.target_url,c.image_png,0 as sort_order,null::timestamptz as ends_at
 from unnest(array['L1','R1','L2','R2','L3','R3','L4','R4','L5','R5','L6','R6','mobile']) slots(placement)
 cross join lateral (
 select v.id,v.title,v.description,v.target_url,v.image_png from public.ads_campaigns v
 where v.mode='cpc' and v.status='approved' and v.cpc_enabled and p_language=any(v.languages) and (v.placement='shared' or v.placement=slots.placement)
 and public.ads_cpc_price(v.id,p_language,slots.placement)>0
 order by v.id limit 100
 )c
 )x;
$$;
commit;
