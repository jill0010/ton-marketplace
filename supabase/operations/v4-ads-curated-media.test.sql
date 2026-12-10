begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('d',64);a uuid:=gen_random_uuid();m uuid;c uuid;l uuid;g text:='R0lGODlhAwACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQEKAAAACwAAAAAAwACAAAIBgABCBwYEAAh+QQFKAABACwAAAAAAwACAIEAAP8AAAAAAAAAAAAIBgABCBwYEAA7';d jsonb;claim jsonb;
begin
 perform public.ads_configure_external_review(a,true,true,20);
 perform public.ads_configure_moderation(a,'manual','{}',24);
 m:=public.ads_register_curated_media(a,'Original fixture',g,'Operator original graphic');
 d:=jsonb_build_object('title','Curated ad','description','','target_url','https://example.com','languages',jsonb_build_array('en'),'mode','cpc','placement','shared');
 begin perform public.ads_submit_curated_campaign(w,d,m,'ads-media-2026-12-10-v1',false);raise exception 'Consent bypass';exception when others then if sqlerrm<>'Media policy consent required' then raise;end if;end;
 begin perform public.ads_submit_curated_campaign(w,d||jsonb_build_object('image_png',g),m,'ads-media-2026-12-10-v1',true);raise exception 'Raw bypass';exception when others then if sqlerrm<>'Raw customer media prohibited' then raise;end if;end;
 c:=public.ads_submit_curated_campaign(w,d,m,'ads-media-2026-12-10-v1',true);
 if c is distinct from public.ads_submit_curated_campaign(w,d,m,'ads-media-2026-12-10-v1',true) then raise exception 'Duplicate curated ad';end if;
 begin perform public.ads_review_campaign(a,c,'approved');raise exception 'Missing URL evidence bypass';exception when others then if sqlerrm<>'Current curated URL evidence required' then raise;end if;end;
 claim:=public.ads_claim_external_review();l:=(claim->>'lease')::uuid;
 if claim->>'image_png' is not null then raise exception 'Curated image sent to provider';end if;
 if not public.ads_finish_external_review(l,'unavailable','clear') then raise exception 'URL review failed';end if;
 if (select status from public.ads_campaigns where id=c)<>'pending' then raise exception 'Unexpected autoapproval';end if;
 perform public.ads_review_campaign(a,c,'approved');
 if (select status from public.ads_campaigns where id=c)<>'approved' then raise exception 'Manual approval failed';end if;
 perform public.ads_revoke_curated_media(a,m,'Withdraw original graphic');
 if (select status from public.ads_campaigns where id=c)<>'paused' then raise exception 'Revocation did not stop campaign';end if;
 begin perform public.ads_submit_curated_campaign(w,d,m,'ads-media-2026-12-10-v1',true);raise exception 'Revoked selection bypass';exception when others then if sqlerrm<>'Curated media unavailable' then raise;end if;end;
 if has_table_privilege('anon','public.ads_curated_media','SELECT') or has_function_privilege('authenticated','public.ads_register_curated_media(uuid,text,text,text)','EXECUTE') then raise exception 'Public library mutation';end if;
end $$;
rollback;
