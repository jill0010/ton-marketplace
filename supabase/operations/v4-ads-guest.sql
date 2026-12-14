-- Guest billing remains opt-in per campaign and disabled at the Edge by default.
begin;
set local lock_timeout='10s';
alter table public.ads_campaigns add column if not exists anonymous_cpc_enabled boolean not null default false;
alter table public.ads_view_receipts add column if not exists guest_network_key text check(guest_network_key ~ '^[0-9a-f]{64}$');
create index if not exists ads_guest_network_time on public.ads_view_receipts(guest_network_key,issued_at desc) where guest_network_key is not null;
create index if not exists ads_guest_actor_time on public.ads_view_receipts(viewer_actor,issued_at desc);
create index if not exists ads_guest_campaign_click on public.ads_view_receipts(campaign_id,clicked_at) where guest_network_key is not null;
create or replace function public.ads_set_cpc_budget(p_campaign uuid,p_wallet text,p_daily bigint,p_total bigint,p_desktop bigint,p_mobile bigint,p_enabled boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.ads_campaigns%rowtype;s public.ads_billing_settings%rowtype;
begin
 select * into strict s from public.ads_billing_settings where id=1 for share;
 select * into strict c from public.ads_campaigns where id=p_campaign and wallet_raw=p_wallet and mode='cpc' for update;
 if p_enabled is null then raise exception 'Explicit authorization required';end if;
 if not p_enabled then update public.ads_campaigns set cpc_enabled=false,anonymous_cpc_enabled=false where id=c.id;return;end if;
 if not s.enabled or c.status<>'approved' or p_daily is null or p_total is null or p_daily<1 or p_total<p_daily or p_total>1000000000000000 or p_desktop is distinct from public.ads_media_rate(s,c.image_png,'desktop') or p_mobile is distinct from public.ads_media_rate(s,c.image_png,'mobile') or (p_desktop=0 and p_mobile=0) then raise exception 'Budget or price unavailable';end if;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for share;
 if not found then raise exception 'Frozen account';end if;
 if p_total<(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id) then raise exception 'Budget below prior spend';end if;
 update public.ads_campaigns set daily_budget_nano=p_daily,total_budget_nano=p_total,desktop_cap_nano=p_desktop,mobile_cap_nano=p_mobile,cpc_enabled=true,anonymous_cpc_enabled=false where id=c.id;
end $$;
create or replace function public.ads_cpc_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('rates',public.ads_billing_snapshot(),'campaigns',coalesce((select jsonb_agg(to_jsonb(c)) from (
 select x.id,cpc_enabled,anonymous_cpc_enabled,daily_budget_nano::text,total_budget_nano::text,desktop_cap_nano::text,mobile_cap_nano::text,
 public.ads_media_rate(s,x.image_png,'desktop')::text as desktop_nano,public.ads_media_rate(s,x.image_png,'mobile')::text as mobile_nano,
 (select coalesce(sum(h.amount_nano),0)::text from public.ads_charges h where h.campaign_id=x.id) as spent_nano
 from public.ads_campaigns x cross join public.ads_billing_settings s where s.id=1 and x.wallet_raw=p_wallet and x.mode='cpc' order by x.created_at desc limit 100)c),'[]'::jsonb));
$$;
create or replace function public.ads_delivery_metadata(p_ids uuid[],p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'anonymous_cpc_enabled',c.anonymous_cpc_enabled,'delivery_pin',c.delivery_pin,'delivery_interval',c.delivery_interval,'ctr',case when s.impressions>=20 then least(1,s.clicks/s.impressions) else null end)),'[]'::jsonb)
 from public.ads_campaigns c left join lateral (select coalesce(sum(d.impressions),0)::numeric impressions,coalesce(sum(d.valid_clicks),0)::numeric clicks from public.ads_daily_stats d where d.campaign_id=c.id and d.language=p_language and d.day>=(now() at time zone 'UTC')::date-6)s on true
 where c.id=any(p_ids) and c.mode='cpc' and c.status='approved';
$$;
create or replace function public.ads_confirm_view(p_receipt uuid,p_viewer text,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;
begin
 select * into r from public.ads_view_receipts where id=p_receipt and viewer_wallet is not distinct from p_viewer and viewer_actor=p_actor for update;
 if not found or r.issued_at<now()-interval '5 minutes' or r.issued_at>now()-interval '1 second' or r.clicked_at is not null or r.rejected_at is not null then return false;end if;
 if r.visible_at is not null then return true;end if;
 if public.ads_cpc_price(r.campaign_id,r.language,r.placement)<>r.price_nano then return false;end if;
 update public.ads_view_receipts set visible_at=now() where id=r.id;
 insert into public.ads_daily_stats(campaign_id,day,language,device,impressions) values(r.campaign_id,(now() at time zone 'UTC')::date,r.language,r.device,1)
 on conflict(campaign_id,day,language,device) do update set impressions=ads_daily_stats.impressions+1;
 return true;
end $$;
create or replace function public.ads_click_verified(p_receipt uuid,p_viewer text,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;charged boolean:=false;
begin
 select * into r from public.ads_view_receipts where id=p_receipt and viewer_wallet is not distinct from p_viewer and viewer_actor=p_actor for update;
 if not found or r.visible_at is null or r.clicked_at is not null or r.rejected_at is not null then return false;end if;
 -- Keep a fixed lock order: billing settings before campaign. If budget,
 -- price, freeze or dedup rejects the click no debit can survive.
 perform 1 from public.ads_billing_settings where id=1 for share;
 begin
  if public.ads_cpc_price(r.campaign_id,r.language,r.placement)=r.price_nano then charged:=public.ads_bill_click(r.id,p_actor);end if;
 exception when others then charged:=false;
 end;
 if charged then return true;end if;
 update public.ads_view_receipts set rejected_at=now() where id=r.id;
 insert into public.ads_daily_stats(campaign_id,day,language,device,invalid_clicks) values(r.campaign_id,(now() at time zone 'UTC')::date,r.language,r.device,1)
 on conflict(campaign_id,day,language,device) do update set invalid_clicks=ads_daily_stats.invalid_clicks+1;
 return false;
end $$;
create or replace function public.ads_bill_click(p_receipt uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;c public.ads_campaigns%rowtype;rate bigint;d date:=(now() at time zone 'UTC')::date;
begin
 select * into strict r from public.ads_view_receipts where id=p_receipt for update;
 if r.clicked_at is not null then return false; end if;
 if r.visible_at is null or r.visible_at<r.issued_at+interval '1 second' or r.visible_at>now() or r.issued_at<now()-interval '5 minutes' then return false;end if;
 select * into strict c from public.ads_campaigns where id=r.campaign_id and status='approved' and mode='cpc' for update;
 if (r.viewer_wallet is null and (r.guest_network_key is null or not c.anonymous_cpc_enabled)) or r.viewer_wallet=c.wallet_raw or not(r.language=any(c.languages)) or (c.placement<>'shared' and c.placement<>r.placement) or ((r.device='mobile')<>(r.placement='mobile')) then return false; end if;
 select public.ads_media_rate(s,c.image_png,r.device) into strict rate from public.ads_billing_settings s where id=1 and enabled for share;
 if not c.cpc_enabled or rate<>r.price_nano or rate<=0 or rate>(case when r.device='mobile' then c.mobile_cap_nano else c.desktop_cap_nano end) then return false; end if;
 if exists(select 1 from public.ads_fixed_bookings fb where fb.placement=r.placement and r.language=any(fb.languages) and fb.starts_at<=now() and fb.ends_at>now() and not exists(select 1 from public.ads_fixed_stops where booking_id=fb.id)) then return false;end if;
 if exists(select 1 from public.ads_view_receipts old where old.campaign_id=c.id and old.viewer_actor=r.viewer_actor and old.id<>r.id and old.clicked_at>=d::timestamp at time zone 'UTC' and (old.guest_network_key is not null or r.guest_network_key is not null)) then return false;end if;
 insert into public.ads_click_dedup values(c.id,r.viewer_key,d) on conflict do nothing;
 if not found then return false; end if;
 if not public.ads_charge(p_receipt,c.id,rate,'cpc',p_actor) then raise exception 'Charge conflict'; end if;
 update public.ads_view_receipts set clicked_at=now() where id=p_receipt;
 insert into public.ads_daily_stats(campaign_id,day,language,device,valid_clicks,spend_nano) values(c.id,d,r.language,r.device,1,rate)
 on conflict(campaign_id,day,language,device) do update set valid_clicks=ads_daily_stats.valid_clicks+1,spend_nano=ads_daily_stats.spend_nano+excluded.spend_nano;
 return true;
end $$;
create or replace function public.ads_authorize_cpc_guest(p_campaign uuid,p_wallet text,p_daily bigint,p_total bigint,p_desktop bigint,p_mobile bigint,p_enabled boolean,p_guest boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_guest is null then raise exception 'Explicit guest authorization required';end if;
 perform public.ads_set_cpc_budget(p_campaign,p_wallet,p_daily,p_total,p_desktop,p_mobile,p_enabled);
 update public.ads_campaigns set anonymous_cpc_enabled=(p_enabled and p_guest) where id=p_campaign and wallet_raw=p_wallet;
end $$;
create or replace function public.ads_guest_issue(p_campaign uuid,p_actor uuid,p_key text,p_network text,p_language text,p_placement text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare rate bigint;v uuid;
begin
 if p_actor is null or p_key is null or p_key !~ '^[0-9a-f]{64}$' or p_network is null or p_network !~ '^[0-9a-f]{64}$' then return null;end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,4817061206));
 perform pg_advisory_xact_lock(hashtextextended(p_network,4817061207));
 if not exists(select 1 from public.ads_campaigns where id=p_campaign and anonymous_cpc_enabled) then return null;end if;
 rate:=public.ads_cpc_price(p_campaign,p_language,p_placement);
 if rate<=0 then return null;end if;
 if exists(select 1 from public.ads_view_receipts where campaign_id=p_campaign and (viewer_actor=p_actor or guest_network_key=p_network) and clicked_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') then return null;end if;
 select id into v from public.ads_view_receipts where campaign_id=p_campaign and viewer_actor=p_actor and viewer_key=p_key and guest_network_key=p_network and language=p_language and placement=p_placement and price_nano=rate and issued_at>now()-interval '5 minutes' and clicked_at is null and rejected_at is null order by issued_at desc limit 1;
 if found then return v;end if;
 if (select count(*) from public.ads_view_receipts where guest_network_key=p_network and issued_at>now()-interval '1 minute')>=30 or (select count(*) from public.ads_view_receipts where guest_network_key=p_network and issued_at>now()-interval '1 day')>=200 or (select count(*) from public.ads_view_receipts where viewer_actor=p_actor and guest_network_key is not null and issued_at>now()-interval '1 day')>=100 then return null;end if;
 insert into public.ads_view_receipts(campaign_id,viewer_key,viewer_actor,guest_network_key,language,device,placement,price_nano) values(p_campaign,p_key,p_actor,p_network,p_language,case when p_placement='mobile' then 'mobile' else 'desktop' end,p_placement,rate) returning id into v;
 return v;
end $$;
create or replace function public.ads_guest_event(p_receipt uuid,p_actor uuid,p_network text,p_click boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;start_day timestamptz:=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
begin
 if p_actor is null or p_network is null or p_network !~ '^[0-9a-f]{64}$' or p_click is null then return false;end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text,4817061206));
 perform pg_advisory_xact_lock(hashtextextended(p_network,4817061207));
 select * into r from public.ads_view_receipts where id=p_receipt and viewer_actor=p_actor and guest_network_key=p_network and viewer_wallet is null for update;
 if not found or r.issued_at<now()-interval '5 minutes' or r.clicked_at is not null or r.rejected_at is not null then return false;end if;
 if not p_click then
  if not exists(select 1 from public.ads_campaigns where id=r.campaign_id and anonymous_cpc_enabled) then return false;end if;
  return public.ads_confirm_view(r.id,null,p_actor);
 end if;
 perform 1 from public.ads_billing_settings where id=1 for share;
 perform 1 from public.ads_campaigns where id=r.campaign_id and anonymous_cpc_enabled for update;
 if not found or r.visible_at is null then return false;end if;
 -- Conservative launch limits, independent of advertiser budget limits.
 if exists(select 1 from public.ads_view_receipts where campaign_id=r.campaign_id and (viewer_actor=p_actor or guest_network_key=p_network) and clicked_at>=start_day)
 or (select count(*) from public.ads_view_receipts where guest_network_key=p_network and clicked_at>=start_day)>=3
 or (select count(*) from public.ads_view_receipts where viewer_actor=p_actor and guest_network_key is not null and clicked_at>=start_day)>=3
 or (select count(*) from public.ads_view_receipts where campaign_id=r.campaign_id and guest_network_key is not null and clicked_at>=start_day)>=10 then return false;end if;
 return public.ads_click_verified(r.id,null,p_actor);
end $$;
revoke all on function public.ads_authorize_cpc_guest(uuid,text,bigint,bigint,bigint,bigint,boolean,boolean),public.ads_guest_issue(uuid,uuid,text,text,text,text),public.ads_guest_event(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.ads_authorize_cpc_guest(uuid,text,bigint,bigint,bigint,bigint,boolean,boolean),public.ads_guest_issue(uuid,uuid,text,text,text,text),public.ads_guest_event(uuid,uuid,text,boolean) to service_role;
commit;
