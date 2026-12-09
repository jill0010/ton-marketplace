-- Optional static images. Keep upload disabled until safety service and procedures are verified.
begin;
alter table public.ads_campaigns add column image_png text,
 add constraint ads_image_png_bounded check(image_png is null or (length(image_png) between 80 and 65536 and image_png ~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$'));
alter table public.ads_external_review_attempts add column image_result text check(image_result in ('clear','flagged','unavailable')), add column image_finished_at timestamptz;
create or replace function public.ads_moderation_guard() returns trigger language plpgsql set search_path=public,pg_catalog as $$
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
  changed:=(new.title,new.description,new.target_url,new.languages,new.mode,new.placement,new.image_png) is distinct from
   (old.title,old.description,old.target_url,old.languages,old.mode,old.placement,old.image_png);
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
create or replace function public.ads_submit_campaign(p_wallet text,p_data jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 insert into public.ads_accounts(wallet_raw) values(p_wallet) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for update;
 if not found then raise exception 'Frozen account'; end if;
 if (select count(*) from public.ads_campaigns where wallet_raw=p_wallet)>=100 then raise exception 'Campaign limit'; end if;
 insert into public.ads_campaigns(wallet_raw,title,description,target_url,languages,mode,placement,image_png)
 values(p_wallet,p_data->>'title',p_data->>'description',p_data->>'target_url',array(select jsonb_array_elements_text(p_data->'languages')),p_data->>'mode',p_data->>'placement',p_data->>'image_png') returning id into v;
 return v;
end $$;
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
 return jsonb_build_object('lease',v,'title',c.title,'description',c.description,'target_url',c.target_url,'image_png',c.image_png);
end $$;
create or replace function public.ads_apply_automatic_decision() returns trigger language plpgsql set search_path=public,pg_catalog as $$
declare s public.ads_moderation_settings%rowtype;c public.ads_campaigns%rowtype;host text;
begin
 if not new.applied or old.applied then return new;end if;
 select * into strict s from public.ads_moderation_settings where id=1;
 if not s.external_enabled or s.mode not in ('hybrid','automatic') or s.policy_revision<>new.policy_revision then return new;end if;
 select * into strict c from public.ads_campaigns where id=new.campaign_id for update;
 if c.moderation_version<>new.version or c.status<>'pending' then return new;end if;
 if c.image_png is not null and new.image_result is distinct from 'clear' then return new;end if;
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
create or replace function public.ads_fixed_display(p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.placement),'[]'::jsonb) from (
 select b.id,c.placement,'fixed'::text as kind,c.title,c.description,c.target_url,c.image_png,0 as sort_order,b.ends_at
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
create or replace function public.ads_cpc_display(p_language text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.placement,x.sort_order),'[]'::jsonb) from (
 select c.id,slots.placement,'cpc'::text as kind,c.title,c.description,c.target_url,c.image_png,0 as sort_order,null::timestamptz as ends_at
 from unnest(array['L1','L2','L3','R1','R2','R3','mobile']) slots(placement)
 cross join lateral (
 select v.id,v.title,v.description,v.target_url,v.image_png from public.ads_campaigns v
 where v.mode='cpc' and v.status='approved' and v.cpc_enabled and p_language=any(v.languages) and (v.placement='shared' or v.placement=slots.placement)
 and public.ads_cpc_price(v.id,p_language,slots.placement)>0
 order by md5(v.id::text||slots.placement||date_trunc('minute',now())::text),v.id limit 6
 )c
 )x;
$$;
create function public.ads_image_approval_guard() returns trigger language plpgsql set search_path=public,pg_catalog as $$
declare a public.ads_external_review_attempts%rowtype;s public.ads_moderation_settings%rowtype;
begin
 if new.image_png is not null and new.status='approved' and old.status<>'approved' then
  select * into strict s from public.ads_moderation_settings where id=1;
  select * into a from public.ads_external_review_attempts where campaign_id=new.id and version=new.moderation_version and applied order by image_finished_at desc nulls last,finished_at desc,id desc limit 1;
  if not found or a.policy_revision<>s.policy_revision or a.image_result is distinct from 'clear' or a.ai_result is distinct from 'clear' or a.url_result is distinct from 'clear' or a.finished_at<now()-make_interval(hours=>s.review_hours) then raise exception 'Current image safety evidence required';end if;
 end if;
 return new;
end $$;
create trigger zz_ads_image_approval_guard before update on public.ads_campaigns for each row execute function public.ads_image_approval_guard();
create function public.ads_finish_image_review(p_lease uuid,p_ai text,p_url text,p_image text) returns boolean
language plpgsql set search_path=public,pg_catalog as $$
declare a public.ads_external_review_attempts%rowtype;c public.ads_campaigns%rowtype;v boolean;
begin
 if p_image is null or p_image not in ('clear','flagged','unavailable') then raise exception 'Invalid image verdict';end if;
 perform 1 from public.ads_moderation_settings where id=1 for update;
 select * into strict a from public.ads_external_review_attempts where id=p_lease for update;
 if a.finished_at is not null then return false;end if;
 select * into strict c from public.ads_campaigns where id=a.campaign_id for update;
 if c.image_png is null or a.version<>c.moderation_version then return false;end if;
 if p_image<>'clear' and p_ai='clear' then raise exception 'Inconsistent image verdict';end if;
 update public.ads_external_review_attempts set image_result=p_image,image_finished_at=clock_timestamp() where id=a.id;
 v:=public.ads_finish_external_review(p_lease,p_ai,p_url);
 if v and p_image<>'clear' then
  update public.ads_campaigns set status=case when status='approved' then 'paused' else status end,cpc_enabled=false where id=c.id;
 end if;
 return v;
end $$;
revoke all on function public.ads_image_approval_guard(),public.ads_finish_image_review(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.ads_image_approval_guard(),public.ads_finish_image_review(uuid,text,text,text) to service_role;
commit;
