-- Run after existing commerce tests and incremental moderation install.
begin;
set local role service_role;
do $$
declare a text:='0:'||repeat('a',64);b text:='0:'||repeat('b',64);actor uuid:=gen_random_uuid();c uuid;d uuid;
begin
 perform public.ads_grant_credit(gen_random_uuid(),a,'gift',1000000000,null,actor,'Fixture credit');
 c:=public.ads_submit_campaign(a,'{"title":"Test","description":"","target_url":"https://example.com","languages":["en"],"mode":"cpc","placement":"shared"}');
 if (select status from public.ads_campaigns where id=c)<>'pending' then raise exception 'Automatic approval';end if;
 perform public.ads_review_campaign(actor,c,'approved');
 if not public.ads_report_campaign(c,b,'scam','test') or public.ads_report_campaign(c,b,'scam','duplicate') then raise exception 'Report dedup';end if;
 if public.ads_recheck_moderation(50)<>1 or (select status from public.ads_campaigns where id=c)<>'approved' then raise exception 'Report alone stopped ad';end if;
 perform public.ads_configure_moderation(actor,'shadow',array['example.com'],24);
 if (select status from public.ads_campaigns where id=c)<>'paused' then raise exception 'Blocked host still live';end if;
 begin perform public.ads_review_campaign(actor,c,'approved');raise exception 'Bypass';exception when others then if sqlerrm='Bypass' then raise;end if;end;
 perform public.ads_configure_moderation(actor,'manual','{}',24);
 perform public.ads_review_campaign(actor,c,'approved');
 update public.ads_campaigns set title='Changed' where id=c;
 if not exists(select 1 from public.ads_campaigns where id=c and status='pending' and moderation_version=2 and not cpc_enabled) then raise exception 'Version bypass';end if;
 perform public.ads_configure_moderation(actor,'paused','{}',24);
 begin d:=public.ads_submit_campaign(a,'{"title":"Test","description":"","target_url":"https://example.com","languages":["en"],"mode":"cpc","placement":"shared"}');raise exception 'Paused bypass';exception when others then if sqlerrm='Paused bypass' then raise;end if;end;
 if has_table_privilege('anon','public.ads_reports','SELECT') or has_function_privilege('authenticated','public.ads_report_campaign(uuid,text,text,text)','EXECUTE') then raise exception 'Report privacy';end if;
end $$;
rollback;
