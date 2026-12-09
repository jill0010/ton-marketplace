begin;
set local role service_role;
do $$
declare w text:='0:'||repeat('a',64);p jsonb:='{"title":"Dedup sample","description":"Test application","target_url":"https://example.org","languages":["zh","en"],"mode":"fixed","placement":"L1"}';a uuid;b uuid;c uuid;
begin
 a:=public.ads_submit_campaign(w,p);
 b:=public.ads_submit_campaign(w,p||'{"languages":["en","zh"]}'::jsonb);
 if a is distinct from b or (select count(*) from public.ads_campaigns where wallet_raw=w)<>1 then raise exception 'Duplicate application';end if;
 c:=public.ads_submit_campaign(w,p||'{"placement":"L2"}'::jsonb);
 if c=a then raise exception 'Different placement deduplicated';end if;
end $$;
rollback;
