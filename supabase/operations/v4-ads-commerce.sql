-- Apply only after v4-ads.sql; no production activation by installation.
begin;
create table public.ads_billing_settings (
 id integer primary key check(id=1),
 enabled boolean not null default false,
 desktop_cpc_nano bigint not null default 0 check(desktop_cpc_nano between 0 and 100000000000),
 mobile_cpc_nano bigint not null default 0 check(mobile_cpc_nano between 0 and 100000000000),
 fixed_daily_nano bigint not null default 0 check(fixed_daily_nano between 0 and 1000000000000)
);
insert into public.ads_billing_settings(id) values(1);
create table public.ads_deposits (
 id uuid primary key default gen_random_uuid(),
 wallet_raw text not null references public.ads_accounts(wallet_raw),
 treasury_raw text not null check(treasury_raw ~ '^0:[0-9a-f]{64}$'),
 amount_nano bigint not null check(amount_nano between 100000000 and 1000000000000000),
 actor uuid not null,
 request_id uuid not null unique,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '10 minutes',
 tx_hash text unique check(tx_hash ~ '^[0-9a-f]{64}$'),
 message_hash text unique check(message_hash ~ '^[0-9a-f]{64}$'),
 buyer_tx_hash text unique check(buyer_tx_hash ~ '^[0-9a-f]{64}$'),
 masterchain_seqno bigint check(masterchain_seqno>0),
 paid_at timestamptz,
 check(wallet_raw<>treasury_raw)
);
create table public.ads_transfers (
 id uuid primary key,
 from_wallet text not null references public.ads_accounts(wallet_raw),
 to_wallet text not null references public.ads_accounts(wallet_raw),
 amount_nano bigint not null check(amount_nano>0),
 actor uuid not null,
 signature_digest text not null unique check(signature_digest ~ '^[0-9a-f]{64}$'),
 created_at timestamptz not null default now(),
 check(from_wallet<>to_wallet)
);
create table public.ads_charges (
 id uuid primary key,
 wallet_raw text not null references public.ads_accounts(wallet_raw),
 campaign_id uuid not null references public.ads_campaigns(id),
 kind text not null check(kind in ('cpc','fixed')),
 amount_nano bigint not null check(amount_nano>0),
 paid_nano bigint not null check(paid_nano>=0),
 gift_nano bigint not null check(gift_nano>=0),
 coupon_nano bigint not null check(coupon_nano>=0),
 created_at timestamptz not null default now(),
 check(amount_nano=paid_nano+gift_nano+coupon_nano)
);
create table public.ads_coupon_spends (
 charge_id uuid not null references public.ads_charges(id) deferrable initially deferred,
 coupon_id uuid not null references public.ads_coupons(id),
 amount_nano bigint not null check(amount_nano>0),
 primary key(charge_id,coupon_id)
);
create table public.ads_fixed_bookings (
 id uuid primary key references public.ads_charges(id),
 campaign_id uuid not null references public.ads_campaigns(id),
 placement text not null check(placement in ('L1','L2','L3','R1','R2','R3')),
 languages text[] not null check(cardinality(languages) between 1 and 8),
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 check(ends_at>starts_at)
);
create index ads_fixed_slot_idx on public.ads_fixed_bookings(placement,starts_at,ends_at);
-- A trusted event verifier must issue view receipts; browser event payloads
-- alone never call these billing functions. One billable click per receipt
-- and per pseudonymous viewer/campaign/day; IP alone is not identity.
create table public.ads_view_receipts (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.ads_campaigns(id),
 viewer_key text not null check(viewer_key ~ '^[0-9a-f]{64}$'),
 viewer_wallet text check(viewer_wallet ~ '^0:[0-9a-f]{64}$'),
 language text not null check(language in ('en','ru','ja','fr','es','zh','zh-TW','ar')),
 device text not null check(device in ('desktop','mobile')),
 placement text not null check(placement in ('L1','L2','L3','R1','R2','R3','mobile')),
 price_nano bigint not null check(price_nano>0),
 issued_at timestamptz not null default now(),
 visible_at timestamptz,
 clicked_at timestamptz
);
create table public.ads_click_dedup (
 campaign_id uuid not null references public.ads_campaigns(id),
 viewer_key text not null,
 day date not null,
 primary key(campaign_id,viewer_key,day)
);
alter table public.ads_campaigns add column daily_budget_nano bigint not null default 0 check(daily_budget_nano>=0);
alter table public.ads_campaigns add column total_budget_nano bigint not null default 0 check(total_budget_nano>=0);
alter table public.ads_campaigns add column cpc_enabled boolean not null default false;
alter table public.ads_campaigns add column desktop_cap_nano bigint not null default 0 check(desktop_cap_nano between 0 and 100000000000);
alter table public.ads_campaigns add column mobile_cap_nano bigint not null default 0 check(mobile_cap_nano between 0 and 100000000000);
alter table public.ads_view_receipts add column viewer_actor uuid;
alter table public.ads_view_receipts add column rejected_at timestamptz;
create index ads_receipt_viewer_time on public.ads_view_receipts(viewer_key,issued_at desc);
create index ads_charge_campaign_time on public.ads_charges(campaign_id,created_at);
create index ads_campaign_delivery on public.ads_campaigns(mode,status,cpc_enabled);
do $$
declare t text;
begin
 foreach t in array array['ads_billing_settings','ads_deposits','ads_transfers','ads_charges','ads_coupon_spends','ads_fixed_bookings','ads_view_receipts','ads_click_dedup'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select,insert,update on public.%I to service_role',t);
 end loop;
 revoke update on public.ads_transfers,public.ads_charges,public.ads_coupon_spends,public.ads_fixed_bookings,public.ads_click_dedup from service_role;
end $$;
create function public.ads_prepare_deposit(p_wallet text,p_treasury text,p_amount bigint,p_actor uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.ads_deposits%rowtype;
begin
 if p_wallet=p_treasury or p_amount not between 100000000 and 1000000000000000 or p_request is null or p_actor is null then raise exception 'Invalid deposit'; end if;
 insert into public.ads_accounts(wallet_raw) values(p_wallet) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for update;
 if not found then raise exception 'Frozen account'; end if;
 select * into d from public.ads_deposits where request_id=p_request;
 if found then
  if d.wallet_raw<>p_wallet or d.treasury_raw<>p_treasury or d.amount_nano<>p_amount or d.actor<>p_actor then raise exception 'Conflicting deposit request'; end if;
  return jsonb_build_object('id',d.id,'created',false,'expires_at',d.expires_at,'paid',d.tx_hash is not null);
 end if;
 if exists(select 1 from public.ads_deposits where wallet_raw=p_wallet and tx_hash is null and expires_at>now()) then raise exception 'Active deposit exists'; end if;
 insert into public.ads_deposits(wallet_raw,treasury_raw,amount_nano,actor,request_id) values(p_wallet,p_treasury,p_amount,p_actor,p_request) returning * into d;
 return jsonb_build_object('id',d.id,'created',true,'expires_at',d.expires_at,'paid',false);
end $$;
-- Only authenticated finality verifier may supply original transaction hashes.
-- A frozen account still receives funds already paid; it cannot spend them.
create function public.ads_finalize_deposit(p_id uuid,p_wallet text,p_treasury text,p_amount bigint,p_tx text,p_msg text,p_buyer_tx text,p_mc bigint,p_paid_at timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.ads_deposits%rowtype;
begin
 if p_tx is null or p_msg is null or p_buyer_tx is null or p_tx=p_buyer_tx or p_mc is null or p_mc<1 or p_paid_at is null or p_paid_at>now() then raise exception 'Invalid receipt'; end if;
 select * into strict d from public.ads_deposits where id=p_id for update;
 if d.wallet_raw<>p_wallet or d.treasury_raw<>p_treasury or d.amount_nano<>p_amount or p_paid_at<date_trunc('second',d.created_at) or p_paid_at>d.expires_at then raise exception 'Receipt mismatch'; end if;
 if d.tx_hash is not null then return d.tx_hash=p_tx and d.message_hash=p_msg and d.buyer_tx_hash=p_buyer_tx and d.masterchain_seqno=p_mc and d.paid_at=p_paid_at; end if;
 update public.ads_deposits set tx_hash=p_tx,message_hash=p_msg,buyer_tx_hash=p_buyer_tx,masterchain_seqno=p_mc,paid_at=p_paid_at where id=p_id;
 insert into public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor,reason) values(p_id,p_wallet,'verified_deposit',p_amount,d.actor,'Authenticated TON deposit');
 update public.ads_accounts set paid_nano=paid_nano+p_amount,lifetime_paid_nano=lifetime_paid_nano+p_amount where wallet_raw=p_wallet;
 return true;
end $$;
-- Only a verifier of a fresh, transfer-specific wallet signature may call.
-- No public Edge action yet. Stable lock order prevents opposing transfers
-- deadlocking; no spending of bonus or coupon credit, no lifetime inflation.
create function public.ads_transfer_paid(p_id uuid,p_from text,p_to text,p_amount bigint,p_actor uuid,p_signature_digest text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare t public.ads_transfers%rowtype; a public.ads_accounts%rowtype;
begin
 if p_id is null or p_actor is null or p_from=p_to or p_amount is null or p_amount<1 or p_amount>1000000000000000 or p_signature_digest is null then raise exception 'Invalid transfer'; end if;
 insert into public.ads_accounts(wallet_raw) values(p_to) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw in (p_from,p_to) order by wallet_raw for update;
 select * into t from public.ads_transfers where id=p_id;
 if found then return t.from_wallet=p_from and t.to_wallet=p_to and t.amount_nano=p_amount and t.actor=p_actor and t.signature_digest=p_signature_digest; end if;
 select * into strict a from public.ads_accounts where wallet_raw=p_from;
 if a.frozen or a.paid_nano<p_amount or exists(select 1 from public.ads_accounts where wallet_raw=p_to and frozen) then raise exception 'Transfer unavailable'; end if;
 insert into public.ads_transfers values(p_id,p_from,p_to,p_amount,p_actor,p_signature_digest,now());
 update public.ads_accounts set paid_nano=paid_nano-p_amount where wallet_raw=p_from;
 update public.ads_accounts set paid_nano=paid_nano+p_amount where wallet_raw=p_to;
 insert into public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor,reason) values(p_id,p_from,'transfer_out',p_amount,p_actor,'Internal transfer to '||p_to),(gen_random_uuid(),p_to,'transfer_in',p_amount,p_actor,'Internal transfer from '||p_from);
 return true;
end $$;
-- Internal exact-nano allocation: earliest expiring coupon, then gift, then paid.
-- No negative balances; all changes and ledger entries roll back on failure.
create function public.ads_charge(p_id uuid,p_campaign uuid,p_amount bigint,p_kind text,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ads_campaigns%rowtype; a public.ads_accounts%rowtype; old public.ads_charges%rowtype; coupon record; remaining bigint; used bigint; coupon_used bigint:=0; gift_used bigint; paid_used bigint; total numeric;
begin
 if p_id is null or p_actor is null or p_kind not in ('cpc','fixed') or p_amount is null or p_amount<1 or p_amount>1000000000000000 then raise exception 'Invalid charge'; end if;
 perform 1 from public.ads_billing_settings where id=1 and enabled for share;
 if not found then raise exception 'Billing disabled'; end if;
 select * into strict c from public.ads_campaigns where id=p_campaign for update;
 select * into strict a from public.ads_accounts where wallet_raw=c.wallet_raw for update;
 select * into old from public.ads_charges where id=p_id;
 if found then return old.campaign_id=p_campaign and old.amount_nano=p_amount and old.kind=p_kind; end if;
 if c.status<>'approved' or c.mode<>p_kind or a.frozen then raise exception 'Campaign unavailable'; end if;
 if p_kind='cpc' then
  if not c.cpc_enabled then raise exception 'CPC not authorized';end if;
  select coalesce(sum(amount_nano),0) into total from public.ads_charges where campaign_id=p_campaign;
  if total+p_amount>c.total_budget_nano then raise exception 'Total budget exceeded'; end if;
  select coalesce(sum(amount_nano),0) into total from public.ads_charges where campaign_id=p_campaign and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC';
  if total+p_amount>c.daily_budget_nano then raise exception 'Daily budget exceeded'; end if;
 end if;
 remaining:=p_amount;
 for coupon in select id,remaining_nano from public.ads_coupons where wallet_raw=c.wallet_raw and expires_at>now() and remaining_nano>0 order by expires_at,id for update loop
  used:=least(remaining,coupon.remaining_nano);
  update public.ads_coupons set remaining_nano=remaining_nano-used where id=coupon.id;
  insert into public.ads_coupon_spends values(p_id,coupon.id,used);
  remaining:=remaining-used;coupon_used:=coupon_used+used;
  exit when remaining=0;
 end loop;
 gift_used:=least(remaining,a.gift_nano);remaining:=remaining-gift_used;paid_used:=remaining;
 if paid_used>a.paid_nano then raise exception 'Insufficient credit'; end if;
 update public.ads_accounts set gift_nano=gift_nano-gift_used,paid_nano=paid_nano-paid_used where wallet_raw=c.wallet_raw;
 insert into public.ads_charges(id,wallet_raw,campaign_id,kind,amount_nano,paid_nano,gift_nano,coupon_nano) values(p_id,c.wallet_raw,c.id,p_kind,p_amount,paid_used,gift_used,coupon_used);
 insert into public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor,reason) values(p_id,c.wallet_raw,p_kind,p_amount,p_actor,'Advertising consumption');
 return true;
end $$;
create function public.ads_book_fixed(p_id uuid,p_campaign uuid,p_wallet text,p_days integer,p_expected bigint,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare c public.ads_campaigns%rowtype; b public.ads_fixed_bookings%rowtype; rate bigint; total bigint; start_at timestamptz:=now(); end_at timestamptz;
begin
 if p_days not between 1 and 90 or p_expected is null then raise exception 'Invalid duration'; end if;
 -- Serialize placement/language overlap checks including concurrent requests.
 perform pg_advisory_xact_lock(4817061204);
 select fixed_daily_nano into strict rate from public.ads_billing_settings where id=1 and enabled for share;
 select * into strict c from public.ads_campaigns where id=p_campaign and wallet_raw=p_wallet and mode='fixed' and status='approved' for update;
 select * into b from public.ads_fixed_bookings where id=p_id;
 if found then return b.campaign_id=p_campaign and b.ends_at=b.starts_at+make_interval(days=>p_days) and exists(select 1 from public.ads_charges where id=p_id and amount_nano=p_expected); end if;
 total:=rate*p_days;end_at:=start_at+make_interval(days=>p_days);
 if rate<=0 or total<>p_expected then raise exception 'Price changed'; end if;
 if exists(select 1 from public.ads_fixed_bookings where placement=c.placement and languages&&c.languages and starts_at<end_at and ends_at>start_at) then raise exception 'Placement/language unavailable'; end if;
 if not public.ads_charge(p_id,p_campaign,total,'fixed',p_actor) then raise exception 'Charge conflict'; end if;
 insert into public.ads_fixed_bookings values(p_id,p_campaign,c.placement,c.languages,start_at,end_at);
 return true;
end $$;
-- Trusted verifier registers visibility after a view has really met its
-- minimum threshold. The SQL cannot establish that browser traffic is human.
create function public.ads_bill_click(p_receipt uuid,p_actor uuid)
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
 if exists(select 1 from public.ads_fixed_bookings where placement=r.placement and r.language=any(languages) and starts_at<=now() and ends_at>now()) then return false;end if;
 insert into public.ads_click_dedup values(c.id,r.viewer_key,d) on conflict do nothing;
 if not found then return false; end if;
 if not public.ads_charge(p_receipt,c.id,rate,'cpc',p_actor) then raise exception 'Charge conflict'; end if;
 update public.ads_view_receipts set clicked_at=now() where id=p_receipt;
 insert into public.ads_daily_stats(campaign_id,day,language,device,valid_clicks,spend_nano) values(c.id,d,r.language,r.device,1,rate)
 on conflict(campaign_id,day,language,device) do update set valid_clicks=ads_daily_stats.valid_clicks+1,spend_nano=ads_daily_stats.spend_nano+excluded.spend_nano;
 return true;
end $$;
-- Delivery reads paid, currently active bookings only. Never expose account identity.
create function public.ads_fixed_display(p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.placement),'[]'::jsonb) from (
 select b.id,c.placement,'fixed'::text as kind,c.title,c.description,c.target_url,0 as sort_order,b.ends_at
 from public.ads_fixed_bookings b
 join public.ads_campaigns c on c.id=b.campaign_id
 join public.ads_accounts a on a.wallet_raw=c.wallet_raw
 join public.ads_charges h on h.id=b.id and h.campaign_id=c.id and h.kind='fixed'
 join public.ads_billing_settings s on s.id=1 and s.enabled
 where c.status='approved' and c.mode='fixed' and not a.frozen
 and p_language=any(b.languages) and p_language=any(c.languages)
 and b.starts_at<=now() and b.ends_at>now()
 order by b.placement,b.starts_at,b.id
 ) x;
$$;
create function public.ads_fixed_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'enabled',coalesce((select enabled and fixed_daily_nano>0 from public.ads_billing_settings where id=1),false),
 'daily_nano',coalesce((select fixed_daily_nano::text from public.ads_billing_settings where id=1),'0'),
 'bookings',coalesce((select jsonb_agg(to_jsonb(b) order by b.starts_at desc) from (
 select f.id,f.campaign_id,f.placement,f.languages,f.starts_at,f.ends_at,h.amount_nano::text
 from public.ads_fixed_bookings f join public.ads_campaigns c on c.id=f.campaign_id
 join public.ads_charges h on h.id=f.id where c.wallet_raw=p_wallet
 order by f.starts_at desc limit 100)b),'[]'::jsonb));
$$;
revoke all on function public.ads_fixed_display(text),public.ads_fixed_snapshot(text) from public,anon,authenticated;
grant execute on function public.ads_fixed_display(text),public.ads_fixed_snapshot(text) to service_role;
-- Deposit acceptance and finality are separate. Stopping new deposits never
-- prevents an already submitted transaction from being reconciled.
create table public.ads_deposit_observer_status(
 id integer primary key check(id=1), last_seen_at timestamptz not null
);
alter table public.ads_deposit_observer_status enable row level security;
revoke all on public.ads_deposit_observer_status from public,anon,authenticated,service_role;
grant select,insert,update on public.ads_deposit_observer_status to service_role;
create function public.ads_deposit_ready()
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.ads_deposit_observer_status where id=1 and last_seen_at>now()-interval '5 minutes');
$$;
create function public.ads_deposit_heartbeat()
returns void language sql security invoker set search_path='' as $$
 insert into public.ads_deposit_observer_status values(1,now()) on conflict(id) do update set last_seen_at=excluded.last_seen_at;
$$;
create function public.ads_deposit_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at desc),'[]'::jsonb) from (
 select id,amount_nano::text,created_at,expires_at,paid_at,tx_hash
 from public.ads_deposits where wallet_raw=p_wallet order by created_at desc limit 100)d;
$$;
create function public.ads_deposit_pending(p_after uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(d) order by d.id),'[]'::jsonb) from (
 select id,wallet_raw,treasury_raw,amount_nano::text,created_at,expires_at
 from public.ads_deposits where tx_hash is null and (p_after is null or id>p_after)
 order by id limit 5)d;
$$;
revoke all on function public.ads_deposit_ready(),public.ads_deposit_heartbeat(),public.ads_deposit_snapshot(text),public.ads_deposit_pending(uuid) from public,anon,authenticated;
grant execute on function public.ads_deposit_ready(),public.ads_deposit_heartbeat(),public.ads_deposit_snapshot(text),public.ads_deposit_pending(uuid) to service_role;
-- Rates are operator-configured. A higher CPC rate cannot silently increase
-- an advertiser's previously authorized per-click price.
create function public.ads_billing_snapshot()
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('enabled',enabled,'desktop_nano',desktop_cpc_nano::text,'mobile_nano',mobile_cpc_nano::text,'fixed_nano',fixed_daily_nano::text)
 from public.ads_billing_settings where id=1;
$$;
create function public.ads_configure_billing(p_actor uuid,p_enabled boolean,p_desktop bigint,p_mobile bigint,p_fixed bigint)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_actor is null or p_enabled is null or p_desktop is null or p_desktop not between 0 and 100000000000 or p_mobile is null or p_mobile not between 0 and 100000000000 or p_fixed is null or p_fixed not between 0 and 1000000000000 then raise exception 'Invalid rates';end if;
 update public.ads_billing_settings set enabled=p_enabled,desktop_cpc_nano=p_desktop,mobile_cpc_nano=p_mobile,fixed_daily_nano=p_fixed where id=1;
 if not found then raise exception 'Missing billing settings';end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'billing-configure','Ads',jsonb_build_object('enabled',p_enabled,'desktop_nano',p_desktop::text,'mobile_nano',p_mobile::text,'fixed_nano',p_fixed::text));
end $$;
create function public.ads_cpc_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('rates',public.ads_billing_snapshot(),'campaigns',coalesce((select jsonb_agg(to_jsonb(c)) from (
 select id,cpc_enabled,daily_budget_nano::text,total_budget_nano::text,desktop_cap_nano::text,mobile_cap_nano::text,
 (select coalesce(sum(h.amount_nano),0)::text from public.ads_charges h where h.campaign_id=x.id) as spent_nano
 from public.ads_campaigns x where wallet_raw=p_wallet and mode='cpc' order by created_at desc limit 100)c),'[]'::jsonb));
$$;
create function public.ads_set_cpc_budget(p_campaign uuid,p_wallet text,p_daily bigint,p_total bigint,p_desktop bigint,p_mobile bigint,p_enabled boolean)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.ads_campaigns%rowtype;s public.ads_billing_settings%rowtype;
begin
 select * into strict s from public.ads_billing_settings where id=1 for share;
 select * into strict c from public.ads_campaigns where id=p_campaign and wallet_raw=p_wallet and mode='cpc' for update;
 if p_enabled is null then raise exception 'Explicit authorization required';end if;
 if not p_enabled then update public.ads_campaigns set cpc_enabled=false where id=c.id;return;end if;
 if not s.enabled or c.status<>'approved' or p_daily is null or p_total is null or p_daily<1 or p_total<p_daily or p_total>1000000000000000 or p_desktop is distinct from s.desktop_cpc_nano or p_mobile is distinct from s.mobile_cpc_nano or (p_desktop=0 and p_mobile=0) then raise exception 'Budget or price unavailable';end if;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for share;
 if not found then raise exception 'Frozen account';end if;
 if p_total<(select coalesce(sum(amount_nano),0) from public.ads_charges where campaign_id=c.id) then raise exception 'Budget below prior spend';end if;
 update public.ads_campaigns set daily_budget_nano=p_daily,total_budget_nano=p_total,desktop_cap_nano=p_desktop,mobile_cap_nano=p_mobile,cpc_enabled=true where id=c.id;
end $$;
-- Eligibility is rechecked at receipt issue and charge time, not trusted
-- from the display cache. The reserved slot is not sold twice.
create function public.ads_cpc_price(p_campaign uuid,p_language text,p_placement text)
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
 and not exists(select 1 from public.ads_fixed_bookings b where b.placement=p_placement and p_language=any(b.languages) and b.starts_at<=now() and b.ends_at>now())
 ),0);
$$;
create function public.ads_cpc_display(p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.placement,x.sort_order),'[]'::jsonb) from (
 select c.id,slots.placement,'cpc'::text as kind,c.title,c.description,c.target_url,0 as sort_order,null::timestamptz as ends_at
 from unnest(array['L1','L2','L3','R1','R2','R3','mobile']) slots(placement)
 cross join lateral (
 select v.id,v.title,v.description,v.target_url from public.ads_campaigns v
 where v.mode='cpc' and v.status='approved' and v.cpc_enabled and p_language=any(v.languages) and (v.placement='shared' or v.placement=slots.placement)
 and public.ads_cpc_price(v.id,p_language,slots.placement)>0
 order by md5(v.id::text||slots.placement||date_trunc('minute',now())::text),v.id limit 6
 )c
 )x;
$$;
-- Only the Edge Function supplies a fresh wallet-verified identity. A
-- receipt is tied to the session, campaign, placement, locale and quote.
-- Visibility is a client signal with server time bounds, not proof of humanity.
create function public.ads_issue_view(p_campaign uuid,p_viewer text,p_key text,p_actor uuid,p_language text,p_placement text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare rate bigint;existing uuid;v uuid;
begin
 if p_actor is null or p_viewer is null or p_viewer !~ '^0:[0-9a-f]{64}$' or p_key is null or p_key !~ '^[0-9a-f]{64}$' then return null;end if;
 perform pg_advisory_xact_lock(hashtextextended(p_key,4817061205));
 rate:=public.ads_cpc_price(p_campaign,p_language,p_placement);
 if rate<=0 or exists(select 1 from public.ads_campaigns where id=p_campaign and wallet_raw=p_viewer) then return null;end if;
 if exists(select 1 from public.ads_click_dedup where campaign_id=p_campaign and viewer_key=p_key and day=(now() at time zone 'UTC')::date) then return null;end if;
 select id into existing from public.ads_view_receipts where campaign_id=p_campaign and viewer_key=p_key and viewer_actor=p_actor and placement=p_placement and language=p_language and price_nano=rate and issued_at>now()-interval '5 minutes' and clicked_at is null and rejected_at is null order by issued_at desc limit 1;
 if found then return existing;end if;
 if (select count(*) from public.ads_view_receipts where viewer_key=p_key and issued_at>now()-interval '1 minute')>=30 or (select count(*) from public.ads_view_receipts where viewer_key=p_key and issued_at>now()-interval '1 day')>=500 then return null;end if;
 insert into public.ads_view_receipts(campaign_id,viewer_key,viewer_wallet,viewer_actor,language,device,placement,price_nano)
 values(p_campaign,p_key,p_viewer,p_actor,p_language,case when p_placement='mobile' then 'mobile' else 'desktop' end,p_placement,rate) returning id into v;
 return v;
end $$;
create function public.ads_confirm_view(p_receipt uuid,p_viewer text,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;
begin
 select * into r from public.ads_view_receipts where id=p_receipt and viewer_wallet=p_viewer and viewer_actor=p_actor for update;
 if not found or r.issued_at<now()-interval '5 minutes' or r.issued_at>now()-interval '1 second' or r.clicked_at is not null or r.rejected_at is not null then return false;end if;
 if r.visible_at is not null then return true;end if;
 if public.ads_cpc_price(r.campaign_id,r.language,r.placement)<>r.price_nano then return false;end if;
 update public.ads_view_receipts set visible_at=now() where id=r.id;
 insert into public.ads_daily_stats(campaign_id,day,language,device,impressions) values(r.campaign_id,(now() at time zone 'UTC')::date,r.language,r.device,1)
 on conflict(campaign_id,day,language,device) do update set impressions=ads_daily_stats.impressions+1;
 return true;
end $$;
create function public.ads_click_verified(p_receipt uuid,p_viewer text,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ads_view_receipts%rowtype;charged boolean:=false;
begin
 select * into r from public.ads_view_receipts where id=p_receipt and viewer_wallet=p_viewer and viewer_actor=p_actor for update;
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
revoke all on function public.ads_billing_snapshot(),public.ads_configure_billing(uuid,boolean,bigint,bigint,bigint),public.ads_cpc_snapshot(text),public.ads_set_cpc_budget(uuid,text,bigint,bigint,bigint,bigint,boolean),public.ads_cpc_price(uuid,text,text),public.ads_cpc_display(text),public.ads_issue_view(uuid,text,text,uuid,text,text),public.ads_confirm_view(uuid,text,uuid),public.ads_click_verified(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.ads_billing_snapshot(),public.ads_configure_billing(uuid,boolean,bigint,bigint,bigint),public.ads_cpc_snapshot(text),public.ads_set_cpc_budget(uuid,text,bigint,bigint,bigint,bigint,boolean),public.ads_cpc_price(uuid,text,text),public.ads_cpc_display(text),public.ads_issue_view(uuid,text,text,uuid,text,text),public.ads_confirm_view(uuid,text,uuid),public.ads_click_verified(uuid,text,uuid) to service_role;
-- All functions remain service-only, including the internal charge primitive.
do $$
declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('ads_prepare_deposit','ads_finalize_deposit','ads_transfer_paid','ads_charge','ads_book_fixed','ads_bill_click') loop
  execute format('revoke all on function %s from public,anon,authenticated',f);
  execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
commit;
