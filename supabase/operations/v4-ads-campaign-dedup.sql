begin;
create or replace function public.ads_submit_campaign(p_wallet text,p_data jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v uuid;
begin
 insert into public.ads_accounts(wallet_raw) values(p_wallet) on conflict do nothing;
 perform 1 from public.ads_accounts where wallet_raw=p_wallet and not frozen for update;
 if not found then raise exception 'Frozen account'; end if;
 select id into v from public.ads_campaigns
 where wallet_raw=p_wallet and status in ('pending','approved')
 and title=p_data->>'title' and description=p_data->>'description'
 and target_url=p_data->>'target_url' and mode=p_data->>'mode' and placement=p_data->>'placement'
 and languages @> array(select jsonb_array_elements_text(p_data->'languages'))
 and languages <@ array(select jsonb_array_elements_text(p_data->'languages'))
 and image_png is not distinct from (p_data->>'image_png')
 order by created_at,id limit 1;
 if found then return v;end if;
 if (select count(*) from public.ads_campaigns where wallet_raw=p_wallet)>=100 then raise exception 'Campaign limit'; end if;
 insert into public.ads_campaigns(wallet_raw,title,description,target_url,languages,mode,placement,image_png)
 values(p_wallet,p_data->>'title',p_data->>'description',p_data->>'target_url',array(select jsonb_array_elements_text(p_data->'languages')),p_data->>'mode',p_data->>'placement',p_data->>'image_png') returning id into v;
 return v;
end $$;
commit;
