begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('a',64);viewer text:='0:'||repeat('b',64);a uuid:=gen_random_uuid();c uuid;v uuid;lease_id uuid;book uuid:=gen_random_uuid();g text:='R0lGODlhAwACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQEKAAAACwAAAAAAwACAAAIBgABCBwYEAAh+QQFKAABACwAAAAAAwACAIEAAP8AAAAAAAAAAAAIBgABCBwYEAA7';p text:='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=';s public.ads_billing_settings%rowtype;
begin
 perform public.ads_configure_media_billing(a,true,100,200,1000,200,400,2000,300,600,3000);
 select * into strict s from public.ads_billing_settings where id=1;
 if public.ads_media_rate(s,null,'fixed')<>1000 or public.ads_media_rate(s,p,'fixed')<>2000 or public.ads_media_rate(s,g,'fixed')<>3000 or public.ads_media_rate(s,g,'desktop')<>300 or public.ads_media_rate(s,p,'mobile')<>400 then raise exception 'Wrong creative tier';end if;
 begin perform public.ads_configure_media_billing(a,true,100,200,1000,100,400,2000,300,600,3000);raise exception 'Discount tier accepted';exception when others then if sqlerrm<>'Media rates must exceed lower tiers' then raise;end if;end;
 perform public.ads_grant_credit(gen_random_uuid(),w,'gift',100000000,null,a,'Fixture gift');
 perform public.ads_configure_external_review(a,true,true,20);
 c:=public.ads_submit_campaign_with_policy(w,jsonb_build_object('title','GIF booking','description','','target_url','https://example.com','languages',jsonb_build_array('en'),'mode','fixed','placement','L1','image_png',g),'ads-media-2026-12-10-v1',true);
 lease_id:=(public.ads_claim_external_review()->>'lease')::uuid;
 if public.ads_finish_image_review(lease_id,'clear','clear','clear') is distinct from true then raise exception 'Fixture review';end if;
 perform public.ads_review_campaign(a,c,'approved');
 if public.ads_fixed_snapshot(w)->'campaign_rates'->>c::text<>'3000' then raise exception 'Fixed quote';end if;
 begin perform public.ads_book_fixed(book,c,w,1,1000,a);raise exception 'Text rate charged for GIF';exception when others then if sqlerrm<>'Price changed' then raise;end if;end;
 if not public.ads_book_fixed(book,c,w,1,3000,a) then raise exception 'GIF booking';end if;
 if (select amount_nano from public.ads_charges where id=book)<>3000 then raise exception 'GIF ledger';end if;
 c:=public.ads_submit_campaign_with_policy(w,jsonb_build_object('title','GIF CPC','description','','target_url','https://example.com','languages',jsonb_build_array('ru'),'mode','cpc','placement','shared','image_png',g),'ads-media-2026-12-10-v1',true);
 -- The first campaign's approval can queue a new review; finish any preceding claims.
 for i in 1..3 loop
  lease_id:=(public.ads_claim_external_review()->>'lease')::uuid;
  exit when lease_id is null;
  perform public.ads_finish_image_review(lease_id,'clear','clear','clear');
 end loop;
 perform public.ads_review_campaign(a,c,'approved');
 begin perform public.ads_set_cpc_budget(c,w,10000,20000,100,200,true);raise exception 'Text rate authorized for GIF';exception when others then if sqlerrm<>'Budget or price unavailable' then raise;end if;end;
 perform public.ads_set_cpc_budget(c,w,10000,20000,300,600,true);
 if public.ads_cpc_price(c,'ru','L1')<>300 or public.ads_cpc_price(c,'ru','R6')<>300 or public.ads_cpc_price(c,'ru','mobile')<>600 then raise exception 'CPC tier quote';end if;
 if not exists(select 1 from jsonb_array_elements(public.ads_cpc_display('ru')) x where x->>'id'=c::text and x->>'placement'='R6') then raise exception 'Expanded display missing';end if;
 v:=public.ads_issue_view(c,viewer,repeat('6',64),a,'ru','R6');
 if v is null then raise exception 'Receipt unavailable';end if;
 update public.ads_view_receipts set issued_at=now()-interval '3 seconds' where id=v;
 if not public.ads_confirm_view(v,viewer,a) or not public.ads_click_verified(v,viewer,a) or public.ads_click_verified(v,viewer,a) then raise exception 'CPC receipt';end if;
 if (select amount_nano from public.ads_charges where id=v)<>300 then raise exception 'CPC tier ledger';end if;
 -- Guest traffic requires explicit opt-in and service-only verified receipts.
 if public.ads_guest_issue(c,gen_random_uuid(),repeat('1',64),repeat('2',64),'ru','R6') is not null then raise exception 'Guest without consent';end if;
 perform public.ads_authorize_cpc_guest(c,w,10000,20000,300,600,true,true);
 v:=public.ads_guest_issue(c,a,repeat('1',64),repeat('2',64),'ru','R6');
 if v is not null then raise exception 'Wallet actor already clicked';end if;
 a:=gen_random_uuid();
 v:=public.ads_guest_issue(c,a,repeat('1',64),repeat('2',64),'ru','R6');
 if v is null then raise exception 'Guest receipt missing';end if;
 if public.ads_guest_event(v,a,repeat('2',64),true) or public.ads_guest_event(v,a,repeat('3',64),false) then raise exception 'Unverified guest accepted';end if;
 update public.ads_view_receipts set issued_at=now()-interval '3 seconds' where id=v;
 if not public.ads_guest_event(v,a,repeat('2',64),false) or not public.ads_guest_event(v,a,repeat('2',64),true) or public.ads_guest_event(v,a,repeat('2',64),true) then raise exception 'Guest click verification';end if;
 if (select amount_nano from public.ads_charges where id=v)<>300 then raise exception 'Guest ledger';end if;
 if public.ads_guest_issue(c,gen_random_uuid(),repeat('4',64),repeat('2',64),'ru','L1') is not null then raise exception 'Network repeat';end if;
 perform public.ads_set_cpc_budget(c,w,10000,20000,300,600,true);
 if (select anonymous_cpc_enabled from public.ads_campaigns where id=c) then raise exception 'Guest consent not reset';end if;
 if has_function_privilege('authenticated','public.ads_guest_event(uuid,uuid,text,boolean)','EXECUTE') then raise exception 'Public guest charge';end if;
 perform public.ads_configure_media_billing(a,true,100,200,1000,200,400,2000,350,650,3500);
 if public.ads_cpc_price(c,'ru','L1')<>0 or (select amount_nano from public.ads_charges where id=book)<>3000 then raise exception 'Price increase or historical ledger';end if;
 if has_function_privilege('authenticated','public.ads_configure_media_billing(uuid,boolean,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint,bigint)','EXECUTE') then raise exception 'Public rate control';end if;
end $$;
rollback;
