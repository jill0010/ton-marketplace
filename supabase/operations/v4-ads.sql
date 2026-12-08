-- Staged operation, NOT an automatically applied production migration.
-- Ads is independent from NFT custody, reserves, Premium and negotiation.
begin;
create table public.ads_accounts (
 wallet_raw text primary key check(wallet_raw ~ '^0:[0-9a-f]{64}$'),
 paid_nano bigint not null default 0 check(paid_nano>=0),
 gift_nano bigint not null default 0 check(gift_nano>=0),
 lifetime_paid_nano bigint not null default 0 check(lifetime_paid_nano>=0),
 frozen boolean not null default false,
 created_at timestamptz not null default now()
);
create table public.ads_ledger (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique,
 wallet_raw text not null references public.ads_accounts(wallet_raw),
 kind text not null check(kind in ('gift','coupon','verified_deposit','transfer_in','transfer_out','cpc','fixed','reversal')),
 amount_nano bigint not null check(amount_nano>0),
 actor uuid not null,
 reason text not null check(length(reason) between 5 and 500),
 created_at timestamptz not null default now()
);
create index ads_ledger_wallet_idx on public.ads_ledger(wallet_raw,created_at desc);
create table public.ads_coupons (
 id uuid primary key references public.ads_ledger(id),
 wallet_raw text not null references public.ads_accounts(wallet_raw),
 remaining_nano bigint not null check(remaining_nano>=0),
 expires_at timestamptz not null
);
create table public.ads_campaigns (
 id uuid primary key default gen_random_uuid(),
 wallet_raw text not null references public.ads_accounts(wallet_raw),
 title text not null check(length(title) between 1 and 80),
 description text not null check(length(description)<=180),
 target_url text not null check(length(target_url)<=1024),
 languages text[] not null check(cardinality(languages) between 1 and 8 and languages <@ array['en','ru','ja','fr','es','zh','zh-TW','ar']::text[]),
 mode text not null check(mode in ('cpc','fixed')),
 placement text not null check(placement in ('L1','L2','L3','R1','R2','R3','mobile','shared')),
 status text not null default 'pending' check(status in ('pending','approved','rejected','paused')),
 created_at timestamptz not null default now(),
 check(mode<>'fixed' or placement not in ('mobile','shared'))
);
create index ads_campaigns_wallet_idx on public.ads_campaigns(wallet_raw,created_at desc);
-- Official content uses a separate table; commercial campaigns never enter it.
create table public.ads_official_content (
 id uuid primary key default gen_random_uuid(),
 placement text not null check(placement in ('hero','notice','L1','L2','L3','R1','R2','R3','mobile')),
 kind text not null check(kind in ('official','urgent','promotion','free')),
 title text not null check(length(title) between 1 and 80),
 description text not null check(length(description)<=180),
 target_url text not null check(length(target_url)<=1024),
 languages text[] not null check(cardinality(languages) between 1 and 8 and languages <@ array['en','ru','ja','fr','es','zh','zh-TW','ar']::text[]),
 enabled boolean not null default false,
 sort_order integer not null default 0 check(sort_order between 0 and 10000),
 starts_at timestamptz not null default now(),
 ends_at timestamptz,
 created_at timestamptz not null default now(),
 check(ends_at is null or ends_at>starts_at),
 check(kind<>'urgent' or placement='notice'),
 check(placement<>'notice' or kind in ('official','urgent')),
 check(placement<>'hero' or kind in ('official','promotion'))
);
create table public.ads_admin_audit (
 id uuid primary key default gen_random_uuid(),
 actor uuid not null,
 action text not null,
 target text not null,
 detail jsonb not null,
 created_at timestamptz not null default now()
);
-- Metrics may be written only by a future trusted event processor. No browser
-- supplied counters, no automatic CPC charges in this initial operation.
create table public.ads_daily_stats (
 campaign_id uuid not null references public.ads_campaigns(id),
 day date not null,
 language text not null check(language in ('en','ru','ja','fr','es','zh','zh-TW','ar')),
 device text not null check(device in ('desktop','mobile')),
 impressions bigint not null default 0 check(impressions>=0),
 valid_clicks bigint not null default 0 check(valid_clicks>=0),
 invalid_clicks bigint not null default 0 check(invalid_clicks>=0),
 spend_nano bigint not null default 0 check(spend_nano>=0),
 primary key(campaign_id,day,language,device)
);
do $$
declare t text;
begin
 foreach t in array array['ads_accounts','ads_ledger','ads_coupons','ads_campaigns','ads_official_content','ads_admin_audit','ads_daily_stats'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated, service_role',t);
  execute format('grant select, insert, update on public.%I to service_role',t);
 end loop;
 -- Append-only audit and ledger; no update/delete by service_role.
 revoke update on public.ads_ledger,public.ads_admin_audit from service_role;
end $$;
create function public.ads_grant_credit(p_request uuid,p_wallet text,p_kind text,p_amount bigint,p_expiry timestamptz,p_actor uuid,p_reason text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare existing public.ads_ledger%rowtype; entry_id uuid;
begin
 if p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' or p_kind not in ('gift','coupon')
 or p_amount is null or p_amount<1 or p_amount>1000000000000000
 or p_request is null or p_actor is null or p_reason is null or length(trim(p_reason)) not between 5 and 500
 or (p_kind='coupon' and (p_expiry is null or p_expiry<=now() or p_expiry>now()+interval '366 days'))
 or (p_kind='gift' and p_expiry is not null) then raise exception 'Invalid credit grant'; end if;
 insert into public.ads_accounts(wallet_raw) values(p_wallet) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for update;
 if not found then raise exception 'Account frozen'; end if;
 select * into existing from public.ads_ledger where request_id=p_request;
 if found then
  if existing.wallet_raw<>p_wallet or existing.kind<>p_kind or existing.amount_nano<>p_amount or existing.actor<>p_actor or existing.reason<>trim(p_reason)
  or (p_kind='coupon' and not exists(select 1 from public.ads_coupons where id=existing.id and expires_at=p_expiry)) then
   raise exception 'Conflicting request';
  end if;
  return existing.id;
 end if;
 insert into public.ads_ledger(request_id,wallet_raw,kind,amount_nano,actor,reason)
 values(p_request,p_wallet,p_kind,p_amount,p_actor,trim(p_reason)) returning id into entry_id;
 if p_kind='gift' then update public.ads_accounts set gift_nano=gift_nano+p_amount where wallet_raw=p_wallet;
 else insert into public.ads_coupons(id,wallet_raw,remaining_nano,expires_at) values(entry_id,p_wallet,p_amount,p_expiry); end if;
 return entry_id;
end $$;
create function public.ads_customer_snapshot(p_wallet text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'paid_nano',coalesce((select paid_nano::text from public.ads_accounts where wallet_raw=p_wallet),'0'),
 'gift_nano',coalesce((select gift_nano::text from public.ads_accounts where wallet_raw=p_wallet),'0'),
 'coupon_nano',coalesce((select sum(remaining_nano)::text from public.ads_coupons where wallet_raw=p_wallet and expires_at>now()),'0'),
 'frozen',coalesce((select frozen from public.ads_accounts where wallet_raw=p_wallet),false),
 'campaigns',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from (select id,title,description,target_url,languages,mode,placement,status,created_at from public.ads_campaigns where wallet_raw=p_wallet order by created_at desc limit 100)c),'[]'::jsonb),
 'stats',coalesce((select jsonb_agg(to_jsonb(s)) from (select d.campaign_id,d.day,d.language,d.device,d.impressions::text,d.valid_clicks::text,d.invalid_clicks::text,d.spend_nano::text from public.ads_daily_stats d join public.ads_campaigns c on c.id=d.campaign_id where c.wallet_raw=p_wallet and d.day>=current_date-30 order by d.day desc limit 5000)s),'[]'::jsonb),
 'ledger',coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (select id,kind,amount_nano::text,created_at from public.ads_ledger where wallet_raw=p_wallet order by created_at desc limit 100)l),'[]'::jsonb)
 );
$$;
create function public.ads_account_export(p_after text,p_paid_only boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(a) order by a.wallet_raw),'[]'::jsonb) from (
 select wallet_raw,paid_nano::text,gift_nano::text,lifetime_paid_nano::text,frozen,created_at
 from public.ads_accounts where wallet_raw>coalesce(p_after,'') and (not p_paid_only or lifetime_paid_nano>0)
 order by wallet_raw limit 200)a;
$$;
revoke all on function public.ads_grant_credit(uuid,text,text,bigint,timestamptz,uuid,text), public.ads_customer_snapshot(text), public.ads_account_export(text,boolean) from public,anon,authenticated;
grant execute on function public.ads_grant_credit(uuid,text,text,bigint,timestamptz,uuid,text), public.ads_customer_snapshot(text), public.ads_account_export(text,boolean) to service_role;
create function public.ads_submit_campaign(p_wallet text,p_data jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 insert into public.ads_accounts(wallet_raw) values(p_wallet) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for update;
 if not found then raise exception 'Frozen account'; end if;
 if (select count(*) from public.ads_campaigns where wallet_raw=p_wallet)>=100 then raise exception 'Campaign limit'; end if;
 insert into public.ads_campaigns(wallet_raw,title,description,target_url,languages,mode,placement)
 values(p_wallet,p_data->>'title',p_data->>'description',p_data->>'target_url',array(select jsonb_array_elements_text(p_data->'languages')),p_data->>'mode',p_data->>'placement') returning id into v;
 return v;
end $$;
create function public.ads_save_official(p_actor uuid,p_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 if p_id is null then
  insert into public.ads_official_content(placement,kind,title,description,target_url,languages,enabled,sort_order,starts_at,ends_at)
  values(p_data->>'placement',p_data->>'kind',p_data->>'title',p_data->>'description',p_data->>'target_url',array(select jsonb_array_elements_text(p_data->'languages')),(p_data->>'enabled')::boolean,(p_data->>'sort_order')::integer,(p_data->>'starts_at')::timestamptz,(p_data->>'ends_at')::timestamptz) returning id into v;
 else
  update public.ads_official_content set placement=p_data->>'placement',kind=p_data->>'kind',title=p_data->>'title',description=p_data->>'description',target_url=p_data->>'target_url',languages=array(select jsonb_array_elements_text(p_data->'languages')),enabled=(p_data->>'enabled')::boolean,sort_order=(p_data->>'sort_order')::integer,starts_at=(p_data->>'starts_at')::timestamptz,ends_at=(p_data->>'ends_at')::timestamptz where id=p_id returning id into v;
  if not found then raise exception 'Missing official content'; end if;
 end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'official-save',v::text,p_data);
 return v;
end $$;
create function public.ads_review_campaign(p_actor uuid,p_id uuid,p_status text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_status not in ('approved','rejected','paused') then raise exception 'Invalid review'; end if;
 update public.ads_campaigns set status=p_status where id=p_id;
 if not found then raise exception 'Missing campaign'; end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'campaign-review',p_id::text,jsonb_build_object('status',p_status));
end $$;
create function public.ads_freeze_account(p_actor uuid,p_wallet text,p_frozen boolean,p_reason text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'Reason required'; end if;
 update public.ads_accounts set frozen=p_frozen where wallet_raw=p_wallet;
 if not found then raise exception 'Missing account'; end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'account-freeze',p_wallet,jsonb_build_object('frozen',p_frozen,'reason',p_reason));
end $$;
revoke all on function public.ads_submit_campaign(text,jsonb),public.ads_save_official(uuid,uuid,jsonb),public.ads_review_campaign(uuid,uuid,text),public.ads_freeze_account(uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.ads_submit_campaign(text,jsonb),public.ads_save_official(uuid,uuid,jsonb),public.ads_review_campaign(uuid,uuid,text),public.ads_freeze_account(uuid,text,boolean,text) to service_role;
commit;
