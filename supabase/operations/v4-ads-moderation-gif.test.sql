begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('b',64);actor_id uuid:=gen_random_uuid();c uuid;v_lease uuid;v boolean;g text:='R0lGODlhAwACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQEKAAAACwAAAAAAwACAAAIBgABCBwYEAAh+QQFKAABACwAAAAAAwACAIEAAP8AAAAAAAAAAAAIBgABCBwYEAA7';d jsonb;official_id uuid;
begin
 perform public.ads_configure_external_review(actor_id,true,true,20);
 perform public.ads_configure_trusted_hosts(actor_id,array['example.com']);
 perform public.ads_configure_moderation(actor_id,'hybrid','{}',24);
 d:=jsonb_build_object('title','Animated','description','','target_url','https://example.com','languages',jsonb_build_array('en'),'mode','cpc','placement','shared','image_png',g);
 c:=public.ads_submit_campaign(w,d);
 if c is distinct from public.ads_submit_campaign(w,d) then raise exception 'Duplicate GIF';end if;
 begin perform public.ads_review_campaign(actor_id,c,'approved');raise exception 'GIF approval bypass';exception when others then if sqlerrm<>'Current image safety evidence required' then raise;end if;end;
 v_lease:=(public.ads_claim_external_review()->>'lease')::uuid;
 v:=public.ads_finish_image_review(v_lease,'clear','clear','clear');
 if v is distinct from true then raise exception 'GIF review failed';end if;
 if not exists(select 1 from public.ads_campaigns where id=c and status='pending') then raise exception 'GIF must remain manual';end if;
 perform public.ads_review_campaign(actor_id,c,'approved');
 if not exists(select 1 from public.ads_campaigns where id=c and status='approved' and image_png=g) then raise exception 'GIF manual approval failed';end if;
 official_id:=public.ads_save_official(actor_id,null,jsonb_build_object('placement','hero','kind','promotion','title','Animation','description','','target_url','/premium','languages',jsonb_build_array('en'),'enabled',false,'sort_order',0,'starts_at',now(),'ends_at',null,'image_png',g));
 if not exists(select 1 from public.ads_official_content where id=official_id and image_png=g) then raise exception 'Official image missing';end if;
 if exists(select 1 from public.ads_admin_audit where target=official_id::text and detail ? 'image_png') then raise exception 'Raw media in audit';end if;
end $$;
rollback;
