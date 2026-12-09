-- Incremental review decisions and appeals; no billing or release changes.
begin;
alter table public.ads_moderation_settings drop constraint ads_moderation_settings_mode_check,
 add constraint ads_moderation_settings_mode_check check(mode in ('manual','shadow','hybrid','automatic','paused')),
 add column trusted_hosts text[] not null default '{}',
 add constraint ads_trusted_hosts_limit check(cardinality(trusted_hosts)<=100);
alter table public.ads_campaigns add column auto_approved_at timestamptz;
create table public.ads_appeals(
 id uuid primary key default gen_random_uuid(),campaign_id uuid not null references public.ads_campaigns(id),
 version integer not null, reason text not null check(length(reason) between 10 and 500),
 state text not null default 'open' check(state in ('open','upheld','reopened','superseded')),
 created_at timestamptz not null default now(),decided_at timestamptz,decision_reason text check(length(decision_reason) between 5 and 500),
 unique(campaign_id,version)
);
create index ads_appeals_open_idx on public.ads_appeals(created_at) where state='open';
alter table public.ads_appeals enable row level security;
revoke all on public.ads_appeals from public,anon,authenticated,service_role;
grant select,insert,update on public.ads_appeals to service_role;
create function public.ads_configure_trusted_hosts(p_actor uuid,p_hosts text[]) returns void
language plpgsql set search_path=public,pg_catalog as $$
begin
 if p_actor is null or p_hosts is null or cardinality(p_hosts)>100 or exists(select 1 from unnest(p_hosts) h where h is null or length(h)>253 or h !~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z0-9]{2,63}$') then raise exception 'Invalid trusted hosts';end if;
 update public.ads_moderation_settings set trusted_hosts=p_hosts where id=1;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'moderation-trusted-hosts','1',jsonb_build_object('hosts',p_hosts));
end $$;
create or replace function public.ads_external_policy_change() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 if (new.mode,new.blocked_hosts,new.review_hours,new.external_enabled,new.enforce_unsafe_url,new.daily_review_limit,new.trusted_hosts)
 is distinct from (old.mode,old.blocked_hosts,old.review_hours,old.external_enabled,old.enforce_unsafe_url,old.daily_review_limit,old.trusted_hosts) then
  new.policy_revision:=old.policy_revision+1;
  update public.ads_campaigns set external_due_at=now(),external_lease=null,external_lease_until=null,
   external_verdict=case when external_verdict='unsafe_url' then 'unsafe_url' else 'unchecked' end,external_checked_at=null
   where status in ('approved','pending');
 end if;
 return new;
end $$;
create or replace function public.ads_external_invalidate() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 if new.moderation_version<>old.moderation_version then
  new.auto_approved_at:=null;
  update public.ads_appeals set state='superseded',decided_at=now(),decision_reason='Campaign content changed' where campaign_id=old.id and state='open';
 end if;
 if new.moderation_version<>old.moderation_version or
 (new.status='approved' and old.status<>'approved' and not (new.auto_approved_at is not null and new.auto_approved_at is distinct from old.auto_approved_at and new.external_verdict='no_match')) then
  new.external_due_at:=now();new.external_lease:=null;new.external_lease_until:=null;
  new.external_verdict:='unchecked';new.external_checked_at:=null;
 end if;
 return new;
end $$;
-- Only a completed, applied and current provider result can decide a pending campaign.
create function public.ads_apply_automatic_decision() returns trigger language plpgsql set search_path=public,pg_catalog as $$
declare s public.ads_moderation_settings%rowtype;c public.ads_campaigns%rowtype;host text;
begin
 if not new.applied or old.applied then return new;end if;
 select * into strict s from public.ads_moderation_settings where id=1;
 if not s.external_enabled or s.mode not in ('hybrid','automatic') or s.policy_revision<>new.policy_revision then return new;end if;
 select * into strict c from public.ads_campaigns where id=new.campaign_id for update;
 if c.moderation_version<>new.version or c.status<>'pending' then return new;end if;
 -- Never auto-resume previously paid bookings or charged campaigns.
 if exists(select 1 from public.ads_charges where campaign_id=c.id) or exists(select 1 from public.ads_fixed_bookings where campaign_id=c.id) or
 exists(select 1 from public.ads_appeals where campaign_id=c.id and version=c.moderation_version) then return new;end if;
 if exists(select 1 from public.ads_reports where campaign_id=c.id and version=c.moderation_version) then return new;end if;
 if s.mode='automatic' and new.ai_result='flagged' and new.url_result in ('clear','unsafe') then
  update public.ads_campaigns set status='rejected',cpc_enabled=false where id=c.id;return new;
 end if;
 host:=lower(substring(c.target_url from '^https://([a-zA-Z0-9.-]+)(?:[/?#]|$)'));
 if new.ai_result='clear' and new.url_result='clear' and c.external_verdict='no_match'
 and c.moderation_local='no_local_match' and host=any(s.trusted_hosts) and not c.cpc_enabled
 and exists(select 1 from public.ads_accounts where wallet_raw=c.wallet_raw and not frozen) then
  update public.ads_campaigns set status='approved',auto_approved_at=clock_timestamp(),cpc_enabled=false where id=c.id;
 end if;
 return new;
end $$;
create trigger ads_apply_automatic_decision after update of applied on public.ads_external_review_attempts for each row execute function public.ads_apply_automatic_decision();
create function public.ads_submit_appeal(p_wallet text,p_campaign uuid,p_reason text) returns uuid
language plpgsql set search_path=public,pg_catalog as $$
declare c public.ads_campaigns%rowtype;v uuid;
begin
 if p_reason is null or length(trim(p_reason)) not between 10 and 500 then raise exception 'Invalid appeal';end if;
 select * into strict c from public.ads_campaigns where id=p_campaign and wallet_raw=p_wallet for update;
 if c.status not in ('rejected','paused') then raise exception 'Appeal unavailable';end if;
 insert into public.ads_appeals(campaign_id,version,reason) values(c.id,c.moderation_version,trim(p_reason)) on conflict(campaign_id,version) do nothing returning id into v;
 if v is null then select id into strict v from public.ads_appeals where campaign_id=c.id and version=c.moderation_version;end if;
 return v;
end $$;
create function public.ads_decide_appeal(p_actor uuid,p_id uuid,p_reopen boolean,p_reason text) returns void
language plpgsql set search_path=public,pg_catalog as $$
declare a public.ads_appeals%rowtype;c public.ads_campaigns%rowtype;v_campaign uuid;
begin
 if p_actor is null or p_reopen is null or p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'Invalid appeal decision';end if;
 select campaign_id into strict v_campaign from public.ads_appeals where id=p_id;
 -- Lock campaign first, matching report and edit triggers.
 select * into strict c from public.ads_campaigns where id=v_campaign for update;
 select * into strict a from public.ads_appeals where id=p_id for update;
 if a.state<>'open' or a.version<>c.moderation_version or c.status not in ('rejected','paused') then raise exception 'Appeal no longer current';end if;
 update public.ads_appeals set state=case when p_reopen then 'reopened' else 'upheld' end,decided_at=now(),decision_reason=trim(p_reason) where id=a.id;
 if p_reopen then
  update public.ads_campaigns set status='pending',cpc_enabled=false,moderation_due_at=now(),external_due_at=now(),external_lease=null,external_lease_until=null where id=c.id;
 end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'campaign-appeal',a.id::text,jsonb_build_object('campaign',c.id,'version',a.version,'reopen',p_reopen,'reason',trim(p_reason)));
end $$;
create function public.ads_customer_appeals(p_wallet text) returns jsonb language sql stable set search_path=public,pg_catalog as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) from
 (select a.id,a.campaign_id,a.version,a.reason,a.state,a.created_at,a.decision_reason from public.ads_appeals a join public.ads_campaigns c on c.id=a.campaign_id where c.wallet_raw=p_wallet order by a.created_at desc limit 100)x
$$;
revoke all on function public.ads_configure_trusted_hosts(uuid,text[]),public.ads_apply_automatic_decision(),public.ads_submit_appeal(text,uuid,text),public.ads_decide_appeal(uuid,uuid,boolean,text),public.ads_customer_appeals(text) from public,anon,authenticated;
grant execute on function public.ads_configure_trusted_hosts(uuid,text[]),public.ads_apply_automatic_decision(),public.ads_submit_appeal(text,uuid,text),public.ads_decide_appeal(uuid,uuid,boolean,text),public.ads_customer_appeals(text) to service_role;
commit;
