-- Staged only. Curated media is not a synthetic AI/CSAM verdict.
begin;
create table public.ads_curated_media(
 id uuid primary key default gen_random_uuid(),
 title text not null check(length(trim(title)) between 1 and 80),
 media text not null check((length(media) between 80 and 65536 and media ~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$') or (length(media) between 40 and 262144 and media ~ '^R0lGOD(dh|lh)[A-Za-z0-9+/]*={0,2}$')),
 actor uuid not null, reason text not null check(length(trim(reason)) between 5 and 500),
 created_at timestamptz not null default now(), revoked_at timestamptz, revoke_reason text,
 check((revoked_at is null and revoke_reason is null) or (revoked_at is not null and length(trim(revoke_reason)) between 5 and 500))
);
alter table public.ads_curated_media enable row level security;
revoke all on public.ads_curated_media from public,anon,authenticated,service_role;
grant select,insert,update on public.ads_curated_media to service_role;
alter table public.ads_campaigns add column curated_media_id uuid references public.ads_curated_media(id);
create index ads_curated_campaign_idx on public.ads_campaigns(curated_media_id) where curated_media_id is not null;
create function public.ads_register_curated_media(p_actor uuid,p_title text,p_media text,p_reason text) returns uuid language plpgsql set search_path=public,pg_catalog as $$
declare v uuid;
begin
 perform pg_advisory_xact_lock(20261210,4403);
 if (select count(*) from public.ads_curated_media where revoked_at is null)>=100 then raise exception 'Curated library limit';end if;
 if exists(select 1 from public.ads_curated_media where media=p_media) then raise exception 'Media already registered';end if;
 insert into public.ads_curated_media(actor,title,media,reason) values(p_actor,trim(p_title),p_media,trim(p_reason)) returning id into v;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'curated-media-register',v::text,jsonb_build_object('title',p_title,'reason',p_reason));
 return v;
end $$;
create function public.ads_revoke_curated_media(p_actor uuid,p_id uuid,p_reason text) returns void language plpgsql set search_path=public,pg_catalog as $$
begin
 update public.ads_curated_media set revoked_at=clock_timestamp(),revoke_reason=trim(p_reason) where id=p_id and revoked_at is null;
 if not found then raise exception 'Curated media unavailable';end if;
 update public.ads_campaigns set status='paused',cpc_enabled=false where curated_media_id=p_id and status in ('pending','approved');
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'curated-media-revoke',p_id::text,jsonb_build_object('reason',p_reason));
end $$;
create function public.ads_submit_curated_campaign(p_wallet text,p_data jsonb,p_media uuid,p_policy text,p_accepted boolean) returns uuid language plpgsql set search_path=public,pg_catalog as $$
declare v uuid;m text;langs text[];
begin
 if p_accepted is distinct from true or p_policy is distinct from 'ads-media-2026-12-10-v1' then raise exception 'Media policy consent required';end if;
 if p_data ? 'image_png' then raise exception 'Raw customer media prohibited';end if;
 select media into m from public.ads_curated_media where id=p_media and revoked_at is null for share;
 if not found then raise exception 'Curated media unavailable';end if;
 insert into public.ads_accounts(wallet_raw) values(p_wallet) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for update;
 if not found then raise exception 'Frozen account';end if;
 langs:=array(select jsonb_array_elements_text(p_data->'languages'));
 select id into v from public.ads_campaigns where wallet_raw=p_wallet and curated_media_id=p_media and status in ('pending','approved') and title=p_data->>'title' and description=p_data->>'description' and target_url=p_data->>'target_url' and mode=p_data->>'mode' and placement=p_data->>'placement' and languages @> langs and languages <@ langs order by created_at,id limit 1;
 if found then return v;end if;
 if (select count(*) from public.ads_campaigns where wallet_raw=p_wallet)>=100 then raise exception 'Campaign limit';end if;
 insert into public.ads_campaigns(wallet_raw,title,description,target_url,languages,mode,placement,image_png,curated_media_id)
 values(p_wallet,p_data->>'title',p_data->>'description',p_data->>'target_url',langs,p_data->>'mode',p_data->>'placement',m,p_media) returning id into v;
 insert into public.ads_media_policy_acceptances(campaign_id,wallet_raw,policy_version) values(v,p_wallet,p_policy);
 return v;
end $$;
create function public.ads_curated_campaign_guard() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 if TG_OP='UPDATE' then
  if old.curated_media_id is distinct from new.curated_media_id or (new.curated_media_id is not null and old.image_png is distinct from new.image_png) then raise exception 'Curated media binding immutable';end if;
 end if;
 if new.curated_media_id is not null and new.status in ('pending','approved') then
  perform 1 from public.ads_curated_media where id=new.curated_media_id and revoked_at is null and media=new.image_png for share;
  if not found then raise exception 'Curated media unavailable';end if;
 end if;
 return new;
end $$;
create trigger z_ads_curated_campaign_guard before insert or update on public.ads_campaigns for each row execute function public.ads_curated_campaign_guard();
create or replace function public.ads_image_approval_guard() returns trigger language plpgsql set search_path=public,pg_catalog as $$
declare a public.ads_external_review_attempts%rowtype;s public.ads_moderation_settings%rowtype;
begin
 if new.curated_media_id is not null and new.status='approved' and old.status<>'approved' then
  select * into strict s from public.ads_moderation_settings where id=1;
  if not s.external_enabled or not s.enforce_unsafe_url or s.mode not in ('manual','hybrid','automatic') then raise exception 'Curated URL enforcement required';end if;
  perform 1 from public.ads_curated_media where id=new.curated_media_id and revoked_at is null and media=new.image_png for share;
  if not found then raise exception 'Curated media unavailable';end if;
  select * into a from public.ads_external_review_attempts where campaign_id=new.id and version=new.moderation_version and applied order by finished_at desc,id desc limit 1;
  if not found or a.policy_revision<>s.policy_revision or a.url_result is distinct from 'clear' or a.finished_at<now()-make_interval(hours=>s.review_hours) then raise exception 'Current curated URL evidence required';end if;
  if new.auto_approved_at is distinct from old.auto_approved_at then raise exception 'Curated media requires manual review';end if;
  return new;
 end if;
 if new.image_png is not null and new.status='approved' and old.status<>'approved' then
  select * into strict s from public.ads_moderation_settings where id=1;
  select * into a from public.ads_external_review_attempts where campaign_id=new.id and version=new.moderation_version and applied order by image_finished_at desc nulls last,finished_at desc,id desc limit 1;
  if not found or a.policy_revision<>s.policy_revision or a.image_result is distinct from 'clear' or a.ai_result is distinct from 'clear' or a.url_result is distinct from 'clear' or a.finished_at<now()-make_interval(hours=>s.review_hours) then raise exception 'Current image safety evidence required';end if;
 end if;
 return new;
end $$;

-- The existing URL-only worker receives no curated image bytes; its AI result remains unavailable.
create or replace function public.ads_claim_external_review() returns jsonb language plpgsql set search_path=public,pg_catalog as $$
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
 return jsonb_build_object('lease',v,'title',c.title,'description',c.description,'target_url',c.target_url,'image_png',case when c.curated_media_id is null then c.image_png else null end);
end $$;
create function public.ads_curated_link_stop() returns trigger language plpgsql set search_path=public,pg_catalog as $$
begin
 if new.applied and not old.applied and new.url_result is distinct from 'clear' then
  update public.ads_campaigns set status='paused',cpc_enabled=false where id=new.campaign_id and moderation_version=new.version and curated_media_id is not null and status='approved';
 end if;
 return new;
end $$;
create trigger ads_curated_link_stop after update of applied on public.ads_external_review_attempts for each row execute function public.ads_curated_link_stop();
revoke all on function public.ads_register_curated_media(uuid,text,text,text),public.ads_revoke_curated_media(uuid,uuid,text),public.ads_submit_curated_campaign(text,jsonb,uuid,text,boolean),public.ads_curated_campaign_guard(),public.ads_curated_link_stop() from public,anon,authenticated;
grant execute on function public.ads_register_curated_media(uuid,text,text,text),public.ads_revoke_curated_media(uuid,uuid,text),public.ads_submit_curated_campaign(text,jsonb,uuid,text,boolean),public.ads_curated_campaign_guard(),public.ads_curated_link_stop() to service_role;
commit;
