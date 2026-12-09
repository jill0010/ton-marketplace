begin;
alter table public.ads_billing_settings
 add column image_desktop_nano bigint not null default 0 check(image_desktop_nano between 0 and 100000000000),
 add column image_mobile_nano bigint not null default 0 check(image_mobile_nano between 0 and 100000000000),
 add column image_fixed_nano bigint not null default 0 check(image_fixed_nano between 0 and 1000000000000),
 add column gif_desktop_nano bigint not null default 0 check(gif_desktop_nano between 0 and 100000000000),
 add column gif_mobile_nano bigint not null default 0 check(gif_mobile_nano between 0 and 100000000000),
 add column gif_fixed_nano bigint not null default 0 check(gif_fixed_nano between 0 and 1000000000000);
-- Classify by stored, server-validated creative, not a browser-supplied type.
create function public.ads_media_rate(s public.ads_billing_settings,p_media text,p_kind text)
returns bigint language sql immutable security invoker set search_path='' as $$
 select case
 when p_kind='fixed' then case when p_media is null then s.fixed_daily_nano when left(p_media,6)='R0lGOD' then s.gif_fixed_nano else s.image_fixed_nano end
 when p_kind='desktop' then case when p_media is null then s.desktop_cpc_nano when left(p_media,6)='R0lGOD' then s.gif_desktop_nano else s.image_desktop_nano end
 when p_kind='mobile' then case when p_media is null then s.mobile_cpc_nano when left(p_media,6)='R0lGOD' then s.gif_mobile_nano else s.image_mobile_nano end
 else 0 end;
$$;
revoke all on function public.ads_media_rate(public.ads_billing_settings,text,text) from public,anon,authenticated;
grant execute on function public.ads_media_rate(public.ads_billing_settings,text,text) to service_role;
create or replace function public.ads_book_fixed(p_id uuid,p_campaign uuid,p_wallet text,p_days integer,p_expected bigint,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ads_campaigns%rowtype; b public.ads_fixed_bookings%rowtype; s public.ads_billing_settings%rowtype; rate bigint; total bigint; start_at timestamptz:=now(); end_at timestamptz;
begin
 if p_days not between 1 and 90 or p_expected is null then raise exception 'Invalid duration'; end if;
 -- Serialize placement/language overlap checks including concurrent requests.
 perform pg_advisory_xact_lock(4817061204);
 select * into strict s from public.ads_billing_settings where id=1 and enabled for share;
 select * into strict c from public.ads_campaigns where id=p_campaign and wallet_raw=p_wallet and mode='fixed' and status='approved' for update;
 select * into b from public.ads_fixed_bookings where id=p_id;
 if found then return not exists(select 1 from public.ads_fixed_stops where booking_id=b.id) and b.campaign_id=p_campaign and b.ends_at=b.starts_at+make_interval(days=>p_days) and exists(select 1 from public.ads_charges where id=p_id and amount_nano=p_expected); end if;
 rate:=public.ads_media_rate(s,c.image_png,'fixed');total:=rate*p_days;end_at:=start_at+make_interval(days=>p_days);
 if rate<=0 or total<>p_expected then raise exception 'Price changed'; end if;
 if exists(select 1 from public.ads_fixed_bookings existing where existing.placement=c.placement and existing.languages&&c.languages and existing.starts_at<end_at and existing.ends_at>start_at and not exists(select 1 from public.ads_fixed_stops where booking_id=existing.id)) then raise exception 'Placement/language unavailable'; end if;
 if not public.ads_charge(p_id,p_campaign,total,'fixed',p_actor) then raise exception 'Charge conflict'; end if;
 insert into public.ads_fixed_bookings values(p_id,p_campaign,c.placement,c.languages,start_at,end_at);
 return true;
end $$;
create or replace function public.ads_bill_click(p_receipt uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;c public.ads_campaigns%rowtype;rate bigint;d date:=(now() at time zone 'UTC')::date;
begin
 select * into strict r from public.ads_view_receipts where id=p_receipt for update;
 if r.clicked_at is not null then return false; end if;
 if r.visible_at is null or r.visible_at<r.issued_at+interval '1 second' or r.visible_at>now() or r.issued_at<now()-interval '5 minutes' then return false;end if;
 select * into strict c from public.ads_campaigns where id=r.campaign_id and status='approved' and mode='cpc' for update;
 if r.viewer_wallet=c.wallet_raw or not(r.language=any(c.languages)) or (c.placement<>'shared' and c.placement<>r.placement) or ((r.device='mobile')<>(r.placement='mobile')) then return false; end if;
 select public.ads_media_rate(s,c.image_png,r.device) into strict rate from public.ads_billing_settings s where id=1 and enabled for share;
 if not c.cpc_enabled or rate<>r.price_nano or rate<=0 or rate>(case when r.device='mobile' then c.mobile_cap_nano else c.desktop_cap_nano end) then return false; end if;
 if exists(select 1 from public.ads_fixed_bookings fb where fb.placement=r.placement and r.language=any(fb.languages) and fb.starts_at<=now() and fb.ends_at>now() and not exists(select 1 from public.ads_fixed_stops where booking_id=fb.id)) then return false;end if;
 insert into public.ads_click_dedup values(c.id,r.viewer_key,d) on conflict do nothing;
 if not found then return false; end if;
 if not public.ads_charge(p_receipt,c.id,rate,'cpc',p_actor) then raise exception 'Charge conflict'; end if;
 update public.ads_view_receipts set clicked_at=now() where id=p_receipt;
 insert into public.ads_daily_stats(campaign_id,day,language,device,valid_clicks,spend_nano) values(c.id,d,r.language,r.device,1,rate)
 on conflict(campaign_id,day,language,device) do update set valid_clicks=ads_daily_stats.valid_clicks+1,spend_nano=ads_daily_stats.spend_nano+excluded.spend_nano;
 return true;
end $$;
create or replace function public.ads_cpc_price(p_campaign uuid,p_language text,p_placement text)
returns bigint language sql stable security invoker set search_path='' as $$
 select coalesce((
 select r.rate from public.ads_campaigns c join public.ads_accounts a on a.wallet_raw=c.wallet_raw
 join public.ads_billing_settings s on s.id=1 and s.enabled
 cross join lateral (select public.ads_media_rate(s,c.image_png,case when p_placement='mobile' then 'mobile' else 'desktop' end) as rate)r
 where c.id=p_campaign and c.mode='cpc' and c.status='approved' and c.cpc_enabled and not a.frozen
 and p_language=any(c.languages) and p_placement in ('L1','L2','L3','R1','R2','R3','mobile') and (c.placement='shared' or c.placement=p_placement)
 and r.rate>0 and r.rate<=(case when p_placement='mobile' then c.mobile_cap_nano else c.desktop_cap_nano end)
 and c.total_budget_nano >= r.rate+(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id)
 and c.daily_budget_nano >= r.rate+(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
 and a.paid_nano::numeric+a.gift_nano+(select coalesce(sum(remaining_nano),0) from public.ads_coupons where wallet_raw=c.wallet_raw and expires_at>now())>=r.rate
 and not exists(select 1 from public.ads_fixed_bookings b where b.placement=p_placement and p_language=any(b.languages) and b.starts_at<=now() and b.ends_at>now() and not exists(select 1 from public.ads_fixed_stops where booking_id=b.id))
 ),0);
$$;
create or replace function public.ads_set_cpc_budget(p_campaign uuid,p_wallet text,p_daily bigint,p_total bigint,p_desktop bigint,p_mobile bigint,p_enabled boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.ads_campaigns%rowtype;s public.ads_billing_settings%rowtype;
begin
 select * into strict s from public.ads_billing_settings where id=1 for share;
 select * into strict c from public.ads_campaigns where id=p_campaign and wallet_raw=p_wallet and mode='cpc' for update;
 if p_enabled is null then raise exception 'Explicit authorization required';end if;
 if not p_enabled then update public.ads_campaigns set cpc_enabled=false where id=c.id;return;end if;
 if not s.enabled or c.status<>'approved' or p_daily is null or p_total is null or p_daily<1 or p_total<p_daily or p_total>1000000000000000 or p_desktop is distinct from public.ads_media_rate(s,c.image_png,'desktop') or p_mobile is distinct from public.ads_media_rate(s,c.image_png,'mobile') or (p_desktop=0 and p_mobile=0) then raise exception 'Budget or price unavailable';end if;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for share;
 if not found then raise exception 'Frozen account';end if;
 if p_total<(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id) then raise exception 'Budget below prior spend';end if;
 update public.ads_campaigns set daily_budget_nano=p_daily,total_budget_nano=p_total,desktop_cap_nano=p_desktop,mobile_cap_nano=p_mobile,cpc_enabled=true where id=c.id;
end $$;
create or replace function public.ads_fixed_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'enabled',coalesce((select enabled and (fixed_daily_nano>0 or image_fixed_nano>0 or gif_fixed_nano>0) from public.ads_billing_settings where id=1),false),
 'daily_nano',coalesce((select fixed_daily_nano::text from public.ads_billing_settings where id=1),'0'),
 'campaign_rates',coalesce((select jsonb_object_agg(c.id::text,public.ads_media_rate(s,c.image_png,'fixed')::text) from public.ads_campaigns c cross join public.ads_billing_settings s where s.id=1 and c.wallet_raw=p_wallet and c.mode='fixed'),'{}'::jsonb),
 'bookings',coalesce((select jsonb_agg(to_jsonb(b) order by b.starts_at desc) from (
 select f.id,f.campaign_id,f.placement,f.languages,f.starts_at,f.ends_at,h.amount_nano::text,st.stopped_at,st.state as compensation_state,st.credited_nano::text as credited_nano,st.decision_reason
 from public.ads_fixed_bookings f join public.ads_campaigns c on c.id=f.campaign_id
 join public.ads_charges h on h.id=f.id left join public.ads_fixed_stops st on st.booking_id=f.id where c.wallet_raw=p_wallet
 order by f.starts_at desc limit 100)b),'[]'::jsonb));
$$;
create or replace function public.ads_billing_snapshot()
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('enabled',enabled,'desktop_nano',desktop_cpc_nano::text,'mobile_nano',mobile_cpc_nano::text,'fixed_nano',fixed_daily_nano::text,'image_desktop_nano',image_desktop_nano::text,'image_mobile_nano',image_mobile_nano::text,'image_fixed_nano',image_fixed_nano::text,'gif_desktop_nano',gif_desktop_nano::text,'gif_mobile_nano',gif_mobile_nano::text,'gif_fixed_nano',gif_fixed_nano::text)
 from public.ads_billing_settings where id=1;
$$;
create or replace function public.ads_cpc_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('rates',public.ads_billing_snapshot(),'campaigns',coalesce((select jsonb_agg(to_jsonb(c)) from (
 select x.id,cpc_enabled,daily_budget_nano::text,total_budget_nano::text,desktop_cap_nano::text,mobile_cap_nano::text,
 public.ads_media_rate(s,x.image_png,'desktop')::text as desktop_nano,public.ads_media_rate(s,x.image_png,'mobile')::text as mobile_nano,
 (select coalesce(sum(h.amount_nano),0)::text from public.ads_charges h where h.campaign_id=x.id) as spent_nano
 from public.ads_campaigns x cross join public.ads_billing_settings s where s.id=1 and x.wallet_raw=p_wallet and x.mode='cpc' order by x.created_at desc limit 100)c),'[]'::jsonb));
$$;
create function public.ads_configure_media_billing(p_actor uuid,p_enabled boolean,p_desktop bigint,p_mobile bigint,p_fixed bigint,p_image_desktop_nano bigint,p_image_mobile_nano bigint,p_image_fixed_nano bigint,p_gif_desktop_nano bigint,p_gif_mobile_nano bigint,p_gif_fixed_nano bigint)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_image_desktop_nano is null or p_image_desktop_nano not between 0 and 100000000000 or p_image_mobile_nano is null or p_image_mobile_nano not between 0 and 100000000000 or p_image_fixed_nano is null or p_image_fixed_nano not between 0 and 1000000000000 or p_gif_desktop_nano is null or p_gif_desktop_nano not between 0 and 100000000000 or p_gif_mobile_nano is null or p_gif_mobile_nano not between 0 and 100000000000 or p_gif_fixed_nano is null or p_gif_fixed_nano not between 0 and 1000000000000 then raise exception 'Invalid media rates';end if;
 -- Zero disables the category. Nonzero image/GIF prices must exceed text.
 if (p_image_desktop_nano>0 and p_image_desktop_nano<=p_desktop) or (p_gif_desktop_nano>0 and p_gif_desktop_nano<=greatest(p_desktop,p_image_desktop_nano)) or (p_image_mobile_nano>0 and p_image_mobile_nano<=p_mobile) or (p_gif_mobile_nano>0 and p_gif_mobile_nano<=greatest(p_mobile,p_image_mobile_nano)) or (p_image_fixed_nano>0 and p_image_fixed_nano<=p_fixed) or (p_gif_fixed_nano>0 and p_gif_fixed_nano<=greatest(p_fixed,p_image_fixed_nano)) then raise exception 'Media rates must exceed lower tiers';end if;
 perform public.ads_configure_billing(p_actor,p_enabled,p_desktop,p_mobile,p_fixed);
 update public.ads_billing_settings set image_desktop_nano=p_image_desktop_nano,image_mobile_nano=p_image_mobile_nano,image_fixed_nano=p_image_fixed_nano,gif_desktop_nano=p_gif_desktop_nano,gif_mobile_nano=p_gif_mobile_nano,gif_fixed_nano=p_gif_fixed_nano where id=1;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'media-billing-configure','Ads',public.ads_billing_snapshot());
end $$;
revoke all on function public.ads_configure_media_billing(uuid,boolean,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.ads_configure_media_billing(uuid,boolean,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint) to service_role;
commit;
