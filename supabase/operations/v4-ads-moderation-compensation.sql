-- Fixed slot termination and reviewed, prorated internal credit. No on-chain transfer.
begin;
create table public.ads_fixed_stops(
 booking_id uuid primary key references public.ads_fixed_bookings(id),
 stopped_at timestamptz not null,
 stop_reason text not null check(stop_reason in ('campaign_status','campaign_version','account_frozen','billing_disabled')),
 state text not null default 'pending' check(state in ('pending','credited','denied')),
 decided_at timestamptz, decision_reason text check(length(decision_reason) between 5 and 500),
 credited_nano bigint not null default 0 check(credited_nano>=0),
 credited_paid_nano bigint not null default 0 check(credited_paid_nano>=0),
 credited_gift_nano bigint not null default 0 check(credited_gift_nano>=0),
 credited_coupon_nano bigint not null default 0 check(credited_coupon_nano>=0),
 reversal_request uuid unique,
 check(credited_nano=credited_paid_nano+credited_gift_nano+credited_coupon_nano),
 check((state='pending' and decided_at is null and decision_reason is null and credited_nano=0 and reversal_request is null)
 or (state='denied' and decided_at is not null and decision_reason is not null and credited_nano=0 and reversal_request is null)
 or (state='credited' and decided_at is not null and decision_reason is not null and (credited_nano=0 and reversal_request is null or credited_nano>0 and reversal_request is not null)))
);
alter table public.ads_fixed_stops enable row level security;
revoke all on public.ads_fixed_stops from public,anon,authenticated,service_role;
grant select,insert,update on public.ads_fixed_stops to service_role;
create function public.ads_record_fixed_stop() returns trigger language plpgsql set search_path=public,pg_catalog as $$
declare at_time timestamptz:=clock_timestamp();
begin
 if TG_TABLE_NAME='ads_campaigns' then
  if old.status='approved' and (new.status<>'approved' or old.moderation_version<>new.moderation_version) then
   insert into public.ads_fixed_stops(booking_id,stopped_at,stop_reason)
    select b.id,greatest(b.starts_at,at_time),case when old.moderation_version<>new.moderation_version then 'campaign_version' else 'campaign_status' end
    from public.ads_fixed_bookings b where b.campaign_id=old.id and b.ends_at>at_time on conflict(booking_id) do nothing;
  end if;
 elsif TG_TABLE_NAME='ads_accounts' then
  if not old.frozen and new.frozen then
   insert into public.ads_fixed_stops(booking_id,stopped_at,stop_reason)
    select b.id,greatest(b.starts_at,at_time),'account_frozen' from public.ads_fixed_bookings b join public.ads_charges h on h.id=b.id
    where h.wallet_raw=old.wallet_raw and b.ends_at>at_time on conflict(booking_id) do nothing;
  end if;
 elsif TG_TABLE_NAME='ads_billing_settings' then
  if old.enabled and not new.enabled then
   insert into public.ads_fixed_stops(booking_id,stopped_at,stop_reason)
    select b.id,greatest(b.starts_at,at_time),'billing_disabled' from public.ads_fixed_bookings b where b.ends_at>at_time on conflict(booking_id) do nothing;
  end if;
 end if;
 return new;
end $$;
create trigger ads_fixed_stop_campaign after update on public.ads_campaigns for each row execute function public.ads_record_fixed_stop();
create trigger ads_fixed_stop_account after update of frozen on public.ads_accounts for each row execute function public.ads_record_fixed_stop();
create trigger ads_fixed_stop_billing after update of enabled on public.ads_billing_settings for each row execute function public.ads_record_fixed_stop();
-- Per-source floor, never more than the original allocation; retain original coupon expiry.
create function public.ads_fixed_prorated(p_amount bigint,p_start timestamptz,p_end timestamptz,p_stop timestamptz) returns bigint
language sql immutable strict set search_path=pg_catalog as $$
 select floor(p_amount::numeric*greatest(0::numeric,least(extract(epoch from (p_end-p_start)),extract(epoch from (p_end-p_stop))))/nullif(extract(epoch from (p_end-p_start)),0))::bigint
$$;
create function public.ads_fixed_compensation_quote(p_booking uuid) returns jsonb
language sql stable set search_path=public,pg_catalog as $$
 select jsonb_build_object('paid_nano',q.paid::text,'gift_nano',q.gift::text,'coupon_nano',q.coupon::text,'total_nano',(q.paid+q.gift+q.coupon)::text)
 from public.ads_fixed_stops st join public.ads_fixed_bookings b on b.id=st.booking_id join public.ads_charges h on h.id=b.id
 cross join lateral(select public.ads_fixed_prorated(h.paid_nano,b.starts_at,b.ends_at,st.stopped_at) as paid,
 public.ads_fixed_prorated(h.gift_nano,b.starts_at,b.ends_at,st.stopped_at) as gift,
 coalesce((select sum(public.ads_fixed_prorated(sp.amount_nano,b.starts_at,b.ends_at,st.stopped_at)) from public.ads_coupon_spends sp where sp.charge_id=b.id),0)::bigint as coupon)q
 where st.booking_id=p_booking and h.kind='fixed'
$$;
create function public.ads_fixed_compensation_list() returns jsonb
language sql stable set search_path=public,pg_catalog as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by (x.state='pending') desc,x.stopped_at desc),'[]'::jsonb) from (
 select st.booking_id,st.state,st.stopped_at,st.stop_reason,st.decision_reason,st.credited_nano::text,h.wallet_raw,b.campaign_id,b.starts_at,b.ends_at,h.amount_nano::text,public.ads_fixed_compensation_quote(b.id) as quote
 from public.ads_fixed_stops st join public.ads_fixed_bookings b on b.id=st.booking_id join public.ads_charges h on h.id=b.id
 order by (st.state='pending') desc,st.stopped_at desc,b.id limit 100)x
$$;
create function public.ads_decide_fixed_compensation(p_actor uuid,p_booking uuid,p_approve boolean,p_expected bigint,p_reason text) returns boolean
language plpgsql set search_path=public,pg_catalog as $$
declare st public.ads_fixed_stops%rowtype;b public.ads_fixed_bookings%rowtype;h public.ads_charges%rowtype;q jsonb;cp record;v_paid bigint;v_gift bigint;v_coupon bigint;v_total bigint;v_amount bigint;v_request uuid;
begin
 if p_actor is null or p_approve is null or p_expected is null or p_expected<0 or p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'Invalid compensation decision';end if;
 select * into strict b from public.ads_fixed_bookings where id=p_booking;
 select * into strict h from public.ads_charges where id=b.id and kind='fixed' and campaign_id=b.campaign_id;
 -- Account then compensation record then coupon locks: match existing balance operations.
 perform 1 from public.ads_accounts where wallet_raw=h.wallet_raw for update;
 if not found then raise exception 'Missing account';end if;
 select * into strict st from public.ads_fixed_stops where booking_id=b.id for update;
 if st.state<>'pending' then return st.state=(case when p_approve then 'credited' else 'denied' end) and st.credited_nano=p_expected;end if;
 if st.stopped_at<b.starts_at or st.stopped_at>=b.ends_at then raise exception 'Invalid stop time';end if;
 q:=public.ads_fixed_compensation_quote(b.id);v_paid:=(q->>'paid_nano')::bigint;v_gift:=(q->>'gift_nano')::bigint;v_coupon:=(q->>'coupon_nano')::bigint;v_total:=(q->>'total_nano')::bigint;
 if not p_approve then v_paid:=0;v_gift:=0;v_coupon:=0;v_total:=0;end if;
 if v_total is null or v_total<>p_expected or v_total>h.amount_nano then raise exception 'Compensation quote mismatch';end if;
 if p_approve then
  if (select coalesce(sum(amount_nano),0) from public.ads_coupon_spends where charge_id=b.id)<>h.coupon_nano then raise exception 'Coupon allocation mismatch';end if;
  for cp in select sp.coupon_id,sp.amount_nano from public.ads_coupon_spends sp where sp.charge_id=b.id order by sp.coupon_id loop
   v_amount:=public.ads_fixed_prorated(cp.amount_nano,b.starts_at,b.ends_at,st.stopped_at);
   if v_amount>0 then
    update public.ads_coupons set remaining_nano=remaining_nano+v_amount where id=cp.coupon_id and wallet_raw=h.wallet_raw;
    if not found then raise exception 'Coupon owner mismatch';end if;
   end if;
  end loop;
  update public.ads_accounts set paid_nano=paid_nano+v_paid,gift_nano=gift_nano+v_gift where wallet_raw=h.wallet_raw;
  if v_total>0 then
   v_request:=gen_random_uuid();
   insert into public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor,reason) values(v_request,h.wallet_raw,'reversal',v_total,p_actor,'Fixed slot compensation '||b.id::text);
  end if;
 end if;
 update public.ads_fixed_stops set state=case when p_approve then 'credited' else 'denied' end,decided_at=now(),decision_reason=trim(p_reason),
 credited_nano=v_total,credited_paid_nano=v_paid,credited_gift_nano=v_gift,credited_coupon_nano=v_coupon,reversal_request=v_request where booking_id=b.id;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'fixed-compensation',b.id::text,jsonb_build_object('approved',p_approve,'reason',trim(p_reason),'credited_nano',v_total::text,'paid_nano',v_paid::text,'gift_nano',v_gift::text,'coupon_nano',v_coupon::text));
 return true;
end $$;
create or replace function public.ads_book_fixed(p_id uuid,p_campaign uuid,p_wallet text,p_days integer,p_expected bigint,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ads_campaigns%rowtype; b public.ads_fixed_bookings%rowtype; rate bigint; total bigint; start_at timestamptz:=now(); end_at timestamptz;
begin
 if p_days not between 1 and 90 or p_expected is null then raise exception 'Invalid duration'; end if;
 -- Serialize placement/language overlap checks including concurrent requests.
 perform pg_advisory_xact_lock(4817061204);
 select fixed_daily_nano into strict rate from public.ads_billing_settings where id=1 and enabled for share;
 select * into strict c from public.ads_campaigns where id=p_campaign and wallet_raw=p_wallet and mode='fixed' and status='approved' for update;
 select * into b from public.ads_fixed_bookings where id=p_id;
 if found then return not exists(select 1 from public.ads_fixed_stops where booking_id=b.id) and b.campaign_id=p_campaign and b.ends_at=b.starts_at+make_interval(days=>p_days) and exists(select 1 from public.ads_charges where id=p_id and amount_nano=p_expected); end if;
 total:=rate*p_days;end_at:=start_at+make_interval(days=>p_days);
 if rate<=0 or total<>p_expected then raise exception 'Price changed'; end if;
 if exists(select 1 from public.ads_fixed_bookings existing where existing.placement=c.placement and existing.languages&&c.languages and existing.starts_at<end_at and existing.ends_at>start_at and not exists(select 1 from public.ads_fixed_stops where booking_id=existing.id)) then raise exception 'Placement/language unavailable'; end if;
 if not public.ads_charge(p_id,p_campaign,total,'fixed',p_actor) then raise exception 'Charge conflict'; end if;
 insert into public.ads_fixed_bookings values(p_id,p_campaign,c.placement,c.languages,start_at,end_at);
 return true;
end $$;
create or replace function public.ads_fixed_display(p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.placement),'[]'::jsonb) from (
 select b.id,c.id as campaign_id,c.placement,'fixed'::text as kind,c.title,c.description,c.target_url,c.image_png,0 as sort_order,b.ends_at
 from public.ads_fixed_bookings b
 join public.ads_campaigns c on c.id=b.campaign_id
 join public.ads_accounts a on a.wallet_raw=c.wallet_raw
 join public.ads_charges h on h.id=b.id and h.campaign_id=c.id and h.kind='fixed'
 join public.ads_billing_settings s on s.id=1 and s.enabled
 where c.status='approved' and c.mode='fixed' and not a.frozen
 and p_language=any(b.languages) and p_language=any(c.languages)
 and b.starts_at<=now() and b.ends_at>now() and not exists(select 1 from public.ads_fixed_stops where booking_id=b.id)
 order by b.placement,b.starts_at,b.id
 ) x;
$$;
create or replace function public.ads_cpc_price(p_campaign uuid,p_language text,p_placement text)
returns bigint language sql stable security invoker set search_path='' as $$
 select coalesce((
 select r.rate from public.ads_campaigns c join public.ads_accounts a on a.wallet_raw=c.wallet_raw
 join public.ads_billing_settings s on s.id=1 and s.enabled
 cross join lateral (select case when p_placement='mobile' then s.mobile_cpc_nano else s.desktop_cpc_nano end as rate)r
 where c.id=p_campaign and c.mode='cpc' and c.status='approved' and c.cpc_enabled and not a.frozen
 and p_language=any(c.languages) and p_placement in ('L1','L2','L3','R1','R2','R3','mobile') and (c.placement='shared' or c.placement=p_placement)
 and r.rate>0 and r.rate<=(case when p_placement='mobile' then c.mobile_cap_nano else c.desktop_cap_nano end)
 and c.total_budget_nano >= r.rate+(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id)
 and c.daily_budget_nano >= r.rate+(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
 and a.paid_nano::numeric+a.gift_nano+(select coalesce(sum(remaining_nano),0) from public.ads_coupons where wallet_raw=c.wallet_raw and expires_at>now())>=r.rate
 and not exists(select 1 from public.ads_fixed_bookings b where b.placement=p_placement and p_language=any(b.languages) and b.starts_at<=now() and b.ends_at>now() and not exists(select 1 from public.ads_fixed_stops where booking_id=b.id))
 ),0);
$$;
create or replace function public.ads_fixed_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'enabled',coalesce((select enabled and fixed_daily_nano>0 from public.ads_billing_settings where id=1),false),
 'daily_nano',coalesce((select fixed_daily_nano::text from public.ads_billing_settings where id=1),'0'),
 'bookings',coalesce((select jsonb_agg(to_jsonb(b) order by b.starts_at desc) from (
 select f.id,f.campaign_id,f.placement,f.languages,f.starts_at,f.ends_at,h.amount_nano::text,st.stopped_at,st.state as compensation_state,st.credited_nano::text as credited_nano,st.decision_reason
 from public.ads_fixed_bookings f join public.ads_campaigns c on c.id=f.campaign_id
 join public.ads_charges h on h.id=f.id left join public.ads_fixed_stops st on st.booking_id=f.id where c.wallet_raw=p_wallet
 order by f.starts_at desc limit 100)b),'[]'::jsonb));
$$;
create or replace function public.ads_bill_click(p_receipt uuid,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;c public.ads_campaigns%rowtype;rate bigint;d date:=(now() at time zone 'UTC')::date;
begin
 select * into strict r from public.ads_view_receipts where id=p_receipt for update;
 if r.clicked_at is not null then return false; end if;
 if r.visible_at is null or r.visible_at<r.issued_at+interval '1 second' or r.visible_at>now() or r.issued_at<now()-interval '5 minutes' then return false;end if;
 select * into strict c from public.ads_campaigns where id=r.campaign_id and status='approved' and mode='cpc' for update;
 if r.viewer_wallet=c.wallet_raw or not(r.language=any(c.languages)) or (c.placement<>'shared' and c.placement<>r.placement) or ((r.device='mobile')<>(r.placement='mobile')) then return false; end if;
 select case when r.device='mobile' then mobile_cpc_nano else desktop_cpc_nano end into strict rate from public.ads_billing_settings where id=1 and enabled for share;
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
revoke all on function public.ads_record_fixed_stop(),public.ads_fixed_prorated(bigint,timestamptz,timestamptz,timestamptz),public.ads_fixed_compensation_quote(uuid),public.ads_fixed_compensation_list(),public.ads_decide_fixed_compensation(uuid,uuid,boolean,bigint,text) from public,anon,authenticated;
grant execute on function public.ads_record_fixed_stop(),public.ads_fixed_prorated(bigint,timestamptz,timestamptz,timestamptz),public.ads_fixed_compensation_quote(uuid),public.ads_fixed_compensation_list(),public.ads_decide_fixed_compensation(uuid,uuid,boolean,bigint,text) to service_role;
commit;
