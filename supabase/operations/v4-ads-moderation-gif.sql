begin;
alter table public.ads_campaigns drop constraint ads_image_png_bounded, add constraint ads_image_png_bounded check(image_png is null or (length(image_png) between 80 and 65536 and image_png ~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$') or (length(image_png) between 40 and 262144 and image_png ~ '^R0lGOD(dh|lh)[A-Za-z0-9+/]*={0,2}$'));
alter table public.ads_official_content add column image_png text, add constraint ads_official_image_bounded check(image_png is null or (length(image_png) between 80 and 65536 and image_png ~ '^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$') or (length(image_png) between 40 and 262144 and image_png ~ '^R0lGOD(dh|lh)[A-Za-z0-9+/]*={0,2}$'));
create or replace function public.ads_apply_automatic_decision() returns trigger language plpgsql set search_path=public,pg_catalog as $$
declare s public.ads_moderation_settings%rowtype;c public.ads_campaigns%rowtype;host text;
begin
 if not new.applied or old.applied then return new;end if;
 select * into strict s from public.ads_moderation_settings where id=1;
 if not s.external_enabled or s.mode not in ('hybrid','automatic') or s.policy_revision<>new.policy_revision then return new;end if;
 select * into strict c from public.ads_campaigns where id=new.campaign_id for update;
 if c.moderation_version<>new.version or c.status<>'pending' then return new;end if;
 if c.image_png is not null and (new.image_result is distinct from 'clear' or left(c.image_png,6)='R0lGOD') then return new;end if;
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
create or replace function public.ads_save_official(p_actor uuid,p_id uuid,p_data jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 if p_id is null then
  insert into public.ads_official_content(placement,kind,title,description,target_url,languages,enabled,sort_order,starts_at,ends_at,image_png)
  values(p_data->>'placement',p_data->>'kind',p_data->>'title',p_data->>'description',p_data->>'target_url',array(select jsonb_array_elements_text(p_data->'languages')),(p_data->>'enabled')::boolean,(p_data->>'sort_order')::integer,(p_data->>'starts_at')::timestamptz,(p_data->>'ends_at')::timestamptz,p_data->>'image_png') returning id into v;
 else
  update public.ads_official_content set placement=p_data->>'placement',kind=p_data->>'kind',title=p_data->>'title',description=p_data->>'description',target_url=p_data->>'target_url',languages=array(select jsonb_array_elements_text(p_data->'languages')),enabled=(p_data->>'enabled')::boolean,sort_order=(p_data->>'sort_order')::integer,starts_at=(p_data->>'starts_at')::timestamptz,ends_at=(p_data->>'ends_at')::timestamptz,image_png=case when p_data ? 'image_png' then p_data->>'image_png' else image_png end where id=p_id returning id into v;
  if not found then raise exception 'Missing official content'; end if;
 end if;
 insert into public.ads_admin_audit(actor,action,target,detail) values(p_actor,'official-save',v::text,(p_data-'image_png')||jsonb_build_object('has_image',exists(select 1 from public.ads_official_content where id=v and image_png is not null)));
 return v;
end $$;
commit;
