begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('a',64);p jsonb:='{"title":"Policy sample","description":"","target_url":"https://example.org","languages":["en"],"mode":"fixed","placement":"L1","image_png":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII="}';a uuid;b uuid;
begin
 begin perform public.ads_submit_campaign_with_policy(w,p,null,false);raise exception 'Consent bypass';exception when others then if sqlerrm<>'Media policy consent required' then raise;end if;end;
 a:=public.ads_submit_campaign_with_policy(w,p,'ads-media-2026-12-10-v1',true);
 b:=public.ads_submit_campaign_with_policy(w,p,'ads-media-2026-12-10-v1',true);
 if a is distinct from b or (select count(*) from public.ads_media_policy_acceptances where campaign_id=a and wallet_raw=w and policy_version='ads-media-2026-12-10-v1')<>1 then raise exception 'Consent evidence';end if;
 perform public.ads_freeze_account(gen_random_uuid(),w,true,'Policy fixture');
 begin perform public.ads_submit_campaign_with_policy(w,p,'ads-media-2026-12-10-v1',true);raise exception 'Frozen bypass';exception when others then if sqlerrm<>'Frozen account' then raise;end if;end;
 if has_function_privilege('anon','public.ads_submit_campaign_with_policy(text,jsonb,text,boolean)','EXECUTE') or has_function_privilege('authenticated','public.ads_submit_campaign_with_policy(text,jsonb,text,boolean)','EXECUTE') then raise exception 'Public consent RPC';end if;
end $$;
rollback;
