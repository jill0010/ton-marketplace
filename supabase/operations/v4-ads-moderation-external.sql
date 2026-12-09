-- Incremental external moderation; no public release or balance changes.
begin;
alter table public.ads_moderation_settings add column external_enabled boolean not null default false,
 add column enforce_unsafe_url boolean not null default false,
 add column daily_review_limit integer not null default 50 check(daily_review_limit between 1 and 500),
 add column policy_revision bigint not null default 1,
 add constraint ads_external_enforcement_requires_enabled check(not enforce_unsafe_url or external_enabled);
alter table public.ads_campaigns add column external_due_at timestamptz not null default now(),
 add column external_lease uuid,
 add column external_lease_until timestamptz,
 add column external_verdict text not null default 'unchecked' check(external_verdict in ('unchecked','no_match','review','unsafe_url','unavailable')),
 add column external_checked_at timestamptz;
create index ads_external_due_idx on public.ads_campaigns(external_due_at) where status in ('approved','pending');
create table public.ads_external_review_attempts (
 id uuid primary key, campaign_id uuid not null references public.ads_campaigns(id),
 version integer not null, policy_revision bigint not null, started_at timestamptz not null default now(),
 finished_at timestamptz, ai_result text check(ai_result in ('clear','flagged','unavailable')),
 url_result text check(url_result in ('clear','unsafe','unavailable')),
 applied boolean not null default false
);
create index ads_external_attempts_time on public.ads_external_review_attempts(started_at);
alter table public.ads_external_review_attempts enable row level security;
revoke all on public.ads_external_review_attempts from public,anon,authenticated,service_role;
grant select,insert,update on public.ads_external_review_attempts to service_role;
create function public.ads_external_invalidate() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 if new.moderation_version<>old.moderation_version or (new.status='approved' and old.status<>'approved') then
  new.external_due_at:=now();new.external_lease:=null;new.external_lease_until:=null;
  new.external_verdict:='unchecked';new.external_checked_at:=null;
 end if;
 return new;
end $$;
-- Trigger order matters: run after the existing ads_moderation_guard.
create trigger zz_ads_external_invalidate before update on public.ads_campaigns for each row execute function public.ads_external_invalidate();
create function public.ads_external_report_due() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 update public.ads_campaigns set external_due_at=now(),external_lease=null,external_lease_until=null where id=new.campaign_id and moderation_version=new.version;
 return new;
end $$;
create trigger ads_external_report_due after insert on public.ads_reports for each row execute function public.ads_external_report_due();
create function public.ads_external_policy_change() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 if (new.mode,new.blocked_hosts,new.review_hours,new.external_enabled,new.enforce_unsafe_url,new.daily_review_limit)
 is distinct from (old.mode,old.blocked_hosts,old.review_hours,old.external_enabled,old.enforce_unsafe_url,old.daily_review_limit) then
  new.policy_revision:=old.policy_revision+1;
  update public.ads_campaigns set external_due_at=now(),external_lease=null,external_lease_until=null,external_verdict='unchecked',external_checked_at=null
   where status in ('approved','pending');
 end if;
 return new;
end $$;
create trigger ads_external_policy_change before update on public.ads_moderation_settings for each row execute function public.ads_external_policy_change();
create function public.ads_configure_external_review(p_actor uuid,p_enabled boolean,p_enforce boolean,p_limit integer) returns void
language plpgsql set search_path=public,pg_catalog as $$
begin
 if p_actor is null or p_enabled is null or p_enforce is null or p_limit is null or p_limit not between 1 and 500 or (p_enforce and not p_enabled) then raise exception 'Invalid external review settings';end if;
 update public.ads_moderation_settings set external_enabled=p_enabled,enforce_unsafe_url=p_enforce,daily_review_limit=p_limit where id=1;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'external-review-settings','1',jsonb_build_object('enabled',p_enabled,'enforce_unsafe_url',p_enforce,'daily_review_limit',p_limit));
end $$;
create function public.ads_claim_external_review() returns jsonb language plpgsql set search_path=public,pg_catalog as $$
declare s public.ads_moderation_settings%rowtype;c public.ads_campaigns%rowtype;v uuid:=gen_random_uuid();
begin
 select * into strict s from public.ads_moderation_settings where id=1 for update;
 if not s.external_enabled or s.mode='paused' then return null;end if;
 if (select count(*) from public.ads_external_review_attempts where started_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')>=s.daily_review_limit then return null;end if;
 select * into c from public.ads_campaigns where status in ('pending','approved') and external_due_at<=now()
 and (external_lease_until is null or external_lease_until<=now()) order by external_due_at,id limit 1 for update skip locked;
 if not found then return null;end if;
 insert into public.ads_external_review_attempts(id,campaign_id,version,policy_revision) values(v,c.id,c.moderation_version,s.policy_revision);
 update public.ads_campaigns set external_lease=v,external_lease_until=now()+interval '2 minutes' where id=c.id;
 return jsonb_build_object('lease',v,'title',c.title,'description',c.description,'target_url',c.target_url);
end $$;
create function public.ads_finish_external_review(p_lease uuid,p_ai text,p_url text) returns boolean language plpgsql set search_path=public,pg_catalog as $$
declare s public.ads_moderation_settings%rowtype;a public.ads_external_review_attempts%rowtype;c public.ads_campaigns%rowtype;v text;
begin
 if p_ai is null or p_url is null or p_ai not in ('clear','flagged','unavailable') or p_url not in ('clear','unsafe','unavailable') then raise exception 'Invalid verdict';end if;
 select * into strict s from public.ads_moderation_settings where id=1 for update;
 select * into strict a from public.ads_external_review_attempts where id=p_lease for update;
 if a.finished_at is not null then return false;end if;
 select * into strict c from public.ads_campaigns where id=a.campaign_id for update;
 update public.ads_external_review_attempts set finished_at=now(),ai_result=p_ai,url_result=p_url where id=a.id;
 if not s.external_enabled or s.mode='paused' or c.status not in ('approved','pending') or c.external_lease is distinct from p_lease
 or c.external_lease_until is null or c.external_lease_until<=now() or c.moderation_version<>a.version or s.policy_revision<>a.policy_revision then return false;end if;
 v:=case when p_url='unsafe' then 'unsafe_url' when p_ai='flagged' then 'review' when p_ai='unavailable' or p_url='unavailable' then 'unavailable' else 'no_match' end;
 update public.ads_campaigns set external_verdict=v,external_checked_at=now(),external_lease=null,external_lease_until=null,
 external_due_at=now()+case when p_ai='unavailable' or p_url='unavailable' then interval '1 hour' else make_interval(hours=>s.review_hours) end,
 status=case when p_url='unsafe' and s.enforce_unsafe_url and s.mode<>'shadow' then case when c.status='approved' then 'paused' else 'rejected' end else c.status end
 where id=c.id;
 update public.ads_external_review_attempts set applied=true where id=a.id;
 return true;
end $$;
-- A known unsafe URL cannot be manually reapproved while enforcement is active.
create function public.ads_external_approval_guard() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 if new.status='approved' and old.status<>'approved' and old.external_verdict='unsafe_url'
 and new.moderation_version=old.moderation_version
 and exists(select 1 from public.ads_moderation_settings where id=1 and external_enabled and enforce_unsafe_url and mode<>'shadow')
 then raise exception 'Unsafe URL requires correction';end if;
 return new;
end $$;
create trigger zy_ads_external_approval_guard before update on public.ads_campaigns for each row execute function public.ads_external_approval_guard();
revoke all on function public.ads_external_invalidate(),public.ads_external_report_due(),public.ads_external_policy_change(),public.ads_configure_external_review(uuid,boolean,boolean,integer),public.ads_claim_external_review(),public.ads_finish_external_review(uuid,text,text),public.ads_external_approval_guard() from public,anon,authenticated;
grant execute on function public.ads_external_invalidate(),public.ads_external_report_due(),public.ads_external_policy_change(),public.ads_configure_external_review(uuid,boolean,boolean,integer),public.ads_claim_external_review(),public.ads_finish_external_review(uuid,text,text),public.ads_external_approval_guard() to service_role;
commit;
