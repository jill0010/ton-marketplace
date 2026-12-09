-- Incremental Ads moderation. Existing balances, charges and reservations are unchanged.
begin;
alter table public.ads_campaigns add column moderation_version integer not null default 1,
 add column moderation_local text not null default 'unchecked' check(moderation_local in ('unchecked','no_local_match','blocked')),
 add column moderation_due_at timestamptz not null default now();
create table public.ads_moderation_settings (
 id integer primary key check(id=1), mode text not null default 'manual' check(mode in ('manual','shadow','paused')),
 blocked_hosts text[] not null default '{}', review_hours integer not null default 24 check(review_hours between 1 and 168),
 check(cardinality(blocked_hosts)<=100)
);
insert into public.ads_moderation_settings(id) values(1);
create table public.ads_reports (
 id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.ads_campaigns(id),
 version integer not null, reporter_wallet text not null check(reporter_wallet ~ '^0:[0-9a-f]{64}$'),
 category text not null check(category in ('scam','adult','misleading','impersonation','malicious','other')),
 detail text not null check(length(detail)<=500), created_at timestamptz not null default now(),
 unique(campaign_id,version,reporter_wallet)
);
create index ads_reports_wallet_time on public.ads_reports(reporter_wallet,created_at);
create index ads_campaigns_moderation_due on public.ads_campaigns(moderation_due_at);
alter table public.ads_moderation_settings enable row level security;
alter table public.ads_reports enable row level security;
revoke all on public.ads_moderation_settings,public.ads_reports from public,anon,authenticated,service_role;
grant select,update on public.ads_moderation_settings to service_role;
grant select,insert on public.ads_reports to service_role;
-- A local rule is not a URL reputation or AI verdict; no outbound HTTP or DNS.
create function public.ads_local_moderation(p_url text,p_hosts text[]) returns text
language sql immutable set search_path=pg_catalog as $$
 select case when p_url !~ '^https://[a-zA-Z0-9.-]+([/?#]|$)' or exists(
 select 1 from unnest(p_hosts) h where lower(substring(p_url from '^https://([a-zA-Z0-9.-]+)'))=h
 or right(lower(substring(p_url from '^https://([a-zA-Z0-9.-]+)')),length(h)+1)='.'||h)
 then 'blocked' else 'no_local_match' end
$$;
create function public.ads_moderation_guard() returns trigger language plpgsql set search_path=public,pg_catalog as $$
declare s public.ads_moderation_settings%rowtype; changed boolean;
begin
 select * into strict s from public.ads_moderation_settings where id=1;
 if TG_OP='INSERT' then
  if s.mode='paused' then raise exception 'New ads paused';end if;
  new.status:='pending';new.moderation_version:=1;
  new.moderation_local:=public.ads_local_moderation(new.target_url,s.blocked_hosts);
  new.moderation_due_at:=now()+make_interval(hours=>s.review_hours);
  if new.moderation_local='blocked' then new.status:='rejected';end if;
 else
  changed:=(new.title,new.description,new.target_url,new.languages,new.mode,new.placement) is distinct from
   (old.title,old.description,old.target_url,old.languages,old.mode,old.placement);
  if changed then
   if s.mode='paused' then raise exception 'New ads paused';end if;
   new.moderation_version:=old.moderation_version+1;new.status:='pending';new.cpc_enabled:=false;
   new.moderation_local:=public.ads_local_moderation(new.target_url,s.blocked_hosts);
   new.moderation_due_at:=now()+make_interval(hours=>s.review_hours);
   if new.moderation_local='blocked' then new.status:='rejected';end if;
  elsif new.status='approved' and old.status<>'approved' then
   new.moderation_local:=public.ads_local_moderation(new.target_url,s.blocked_hosts);
   if new.moderation_local='blocked' then raise exception 'Blocked link cannot be approved';end if;
   new.moderation_due_at:=now()+make_interval(hours=>s.review_hours);
  end if;
 end if;
 return new;
end $$;
create trigger ads_moderation_guard before insert or update on public.ads_campaigns
 for each row execute function public.ads_moderation_guard();
create function public.ads_report_campaign(p_campaign uuid,p_wallet text,p_category text,p_detail text) returns boolean
language plpgsql set search_path=public,pg_catalog as $$
declare c public.ads_campaigns%rowtype; inserted uuid;
begin
 if p_wallet is null or p_wallet !~ '^0:[0-9a-f]{64}$' then raise exception 'Invalid reporter';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_wallet,4402));
 select * into strict c from public.ads_campaigns where id=p_campaign for update;
 if c.wallet_raw=p_wallet then raise exception 'Self report';end if;
 if exists(select 1 from public.ads_reports where campaign_id=c.id and version=c.moderation_version and reporter_wallet=p_wallet) then return false;end if;
 if c.status<>'approved' then raise exception 'Campaign unavailable';end if;
 if (select count(*) from public.ads_reports where reporter_wallet=p_wallet and created_at>now()-interval '24 hours')>=20 then raise exception 'Report rate limit';end if;
 insert into public.ads_reports(campaign_id,version,reporter_wallet,category,detail)
 values(c.id,c.moderation_version,p_wallet,p_category,p_detail) returning id into inserted;
 update public.ads_campaigns set moderation_due_at=now() where id=c.id;
 return inserted is not null;
end $$;
create function public.ads_recheck_moderation(p_limit integer default 50) returns integer
language plpgsql set search_path=public,pg_catalog as $$
declare c public.ads_campaigns%rowtype;s public.ads_moderation_settings%rowtype;verdict text;n integer:=0;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit';end if;
 select * into strict s from public.ads_moderation_settings where id=1;
 for c in select * from public.ads_campaigns where moderation_due_at<=now()
 and status in ('pending','approved') order by moderation_due_at,id limit p_limit for update skip locked loop
  verdict:=public.ads_local_moderation(c.target_url,s.blocked_hosts);
  update public.ads_campaigns set moderation_local=verdict,
   status=case when verdict='blocked' then case when c.status='approved' then 'paused' else 'rejected' end else c.status end,
   moderation_due_at=now()+make_interval(hours=>s.review_hours) where id=c.id;
  n:=n+1;
 end loop;
 return n;
end $$;
create function public.ads_configure_moderation(p_actor uuid,p_mode text,p_hosts text[],p_hours integer) returns void
language plpgsql set search_path=public,pg_catalog as $$
begin
 if p_actor is null or p_hosts is null or cardinality(p_hosts)>100 or exists(select 1 from unnest(p_hosts) h where h is null or h !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z0-9]{2,63}$' or length(h)>253) then raise exception 'Invalid hosts';end if;
 update public.ads_moderation_settings set mode=p_mode,blocked_hosts=p_hosts,review_hours=p_hours where id=1;
 -- Policy changes take effect on existing campaigns within this same transaction.
 update public.ads_campaigns set moderation_local=public.ads_local_moderation(target_url,p_hosts),
 status=case when public.ads_local_moderation(target_url,p_hosts)='blocked' then case when status='approved' then 'paused' else 'rejected' end else status end,
 moderation_due_at=now() where status in ('pending','approved');
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'moderation-settings','1',jsonb_build_object('mode',p_mode,'blocked_hosts',p_hosts,'review_hours',p_hours));
end $$;
revoke all on function public.ads_local_moderation(text,text[]),public.ads_moderation_guard(),public.ads_report_campaign(uuid,text,text,text),public.ads_recheck_moderation(integer),public.ads_configure_moderation(uuid,text,text[],integer) from public,anon,authenticated;
grant execute on function public.ads_local_moderation(text,text[]),public.ads_moderation_guard(),public.ads_report_campaign(uuid,text,text,text),public.ads_recheck_moderation(integer),public.ads_configure_moderation(uuid,text,text[],integer) to service_role;
commit;
