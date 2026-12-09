begin;
create table public.ads_media_policy_acceptances(
 campaign_id uuid primary key references public.ads_campaigns(id),
 wallet_raw text not null references public.ads_accounts(wallet_raw),
 policy_version text not null check(policy_version='ads-media-2026-12-10-v1'),
 accepted_at timestamptz not null default clock_timestamp()
);
alter table public.ads_media_policy_acceptances enable row level security;
revoke all on public.ads_media_policy_acceptances from public,anon,authenticated;
grant select,insert on public.ads_media_policy_acceptances to service_role;
create function public.ads_submit_campaign_with_policy(p_wallet text,p_data jsonb,p_policy text,p_accepted boolean)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 if p_data->>'image_png' is not null and (p_accepted is distinct from true or p_policy is distinct from 'ads-media-2026-12-10-v1') then raise exception 'Media policy consent required';end if;
 v:=public.ads_submit_campaign(p_wallet,p_data);
 if p_data->>'image_png' is not null then
  insert into public.ads_media_policy_acceptances(campaign_id,wallet_raw,policy_version) values(v,p_wallet,p_policy) on conflict(campaign_id) do nothing;
 end if;
 return v;
end $$;
revoke all on function public.ads_submit_campaign_with_policy(text,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.ads_submit_campaign_with_policy(text,jsonb,text,boolean) to service_role;
commit;
