-- Separate non-secret release switch from credentials. Existing campaigns and balances remain unchanged.
begin;
set local lock_timeout='10s';
alter table public.ads_billing_settings add column if not exists guest_cpc_enabled boolean not null default false;
create or replace function public.ads_set_guest_release(p_actor uuid,p_enabled boolean,p_reason text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_actor is null or p_enabled is null or p_reason is null or length(btrim(p_reason)) not between 5 and 500 then raise exception 'Invalid guest release';end if;
 update public.ads_billing_settings set guest_cpc_enabled=p_enabled where id=1 and (not p_enabled or enabled);
 if not found then raise exception 'Billing unavailable';end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'guest-cpc-release','1',jsonb_build_object('enabled',p_enabled,'reason',btrim(p_reason)));
 return true;
end $$;
create or replace function public.ads_authorize_cpc_guest(p_campaign uuid,p_wallet text,p_daily bigint,p_total bigint,p_desktop bigint,p_mobile bigint,p_enabled boolean,p_guest boolean)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_enabled and p_guest then
 perform 1 from public.ads_billing_settings where id=1 and enabled and guest_cpc_enabled for share;
  if not found then raise exception 'Guest CPC disabled';end if;
 end if;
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
 perform 1 from public.ads_billing_settings where id=1 and enabled and guest_cpc_enabled for share;
 if not found then return null;end if;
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
 perform 1 from public.ads_billing_settings where id=1 and enabled and guest_cpc_enabled for share;
 if not found then return false;end if;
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
create or replace function public.ads_bill_click(p_receipt uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;c public.ads_campaigns%rowtype;rate bigint;d date:=(now() at time zone 'UTC')::date;
begin
 select * into strict r from public.ads_view_receipts where id=p_receipt for update;
 if r.clicked_at is not null then return false; end if;
 if r.visible_at is null or r.visible_at<r.issued_at+interval '1 second' or r.visible_at>now() or r.issued_at<now()-interval '5 minutes' then return false;end if;
 select * into strict c from public.ads_campaigns where id=r.campaign_id and status='approved' and mode='cpc' for update;
 if (r.viewer_wallet is null and (r.guest_network_key is null or not c.anonymous_cpc_enabled)) or r.viewer_wallet=c.wallet_raw or not(r.language=any(c.languages)) or (c.placement<>'shared' and c.placement<>r.placement) or ((r.device='mobile')<>(r.placement='mobile')) then return false; end if;
 select public.ads_media_rate(s,c.image_png,r.device) into strict rate from public.ads_billing_settings s where id=1 and enabled and (r.viewer_wallet is not null or guest_cpc_enabled) for share;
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
revoke all on function public.ads_set_guest_release(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.ads_set_guest_release(uuid,boolean,text) to service_role;
commit;
