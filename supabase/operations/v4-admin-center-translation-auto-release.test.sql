BEGIN;
INSERT INTO auth.sessions(id,user_id) VALUES
 ('10000000-0000-0000-0000-000000000001','0744f173-3f36-438f-b265-9cb3be95ad78'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003');
INSERT INTO public.ci_ops_proofs VALUES
 ('20000000-0000-0000-0000-000000000002',(SELECT wallet FROM v4_ops_private.root_config),'-239',now(),now()+interval '1 day'),
 ('20000000-0000-0000-0000-000000000003','0:'||repeat('a',64),'-239',now(),now()+interval '1 day');
SELECT set_config('request.jwt.claims','{"sub":"0744f173-3f36-438f-b265-9cb3be95ad78","session_id":"10000000-0000-0000-0000-000000000001","aal":"aal2","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.root_invite',public.v4_ops_root_invite()::text,true);
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","session_id":"10000000-0000-0000-0000-000000000003","aal":"aal2","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);RAISE EXCEPTION 'wrong wallet accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":true}',true);
DO $test$ BEGIN
 BEGIN PERFORM public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);RAISE EXCEPTION 'MFA bypass';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $test$;
SELECT set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","session_id":"10000000-0000-0000-0000-000000000002","aal":"aal2","is_anonymous":true}',true);
SELECT public.v4_ops_redeem(current_setting('ci.root_invite')::uuid);
RESET ROLE;

insert into public.ads_campaigns(id,status,moderation_due_at,moderation_version,moderation_local,title,description,target_url) values
('30000000-0000-0000-0000-000000000001','approved',now(),1,'unchecked','Discover beautiful gifts','Explore our collection and find your favorite gifts today.','https://example.com'),
('30000000-0000-0000-0000-000000000002','approved',now(),1,'unchecked','Unknown copy','Original text','https://example.com');
insert into v4_ops_private.translation_jobs(campaign_id,source_version,source_title,source_description,lang,state,provider,translated_title,translated_description)
values
('30000000-0000-0000-0000-000000000001',1,'Discover beautiful gifts','Explore our collection and find your favorite gifts today.','zh','review','cloudflare_free','发现美丽的礼物','探索我们的收藏,今天找到你最喜欢的礼物。'),
('30000000-0000-0000-0000-000000000001',1,'Discover beautiful gifts','Explore our collection and find your favorite gifts today.','fr','review','cloudflare_free','Achetez des cadeaux','Explorez notre collection et trouvez vos cadeaux préférés aujourd''hui.'),
('30000000-0000-0000-0000-000000000002',1,'Unknown copy','Original text','zh','review','cloudflare_free','未知文案','原文');
set local role authenticated;
select public.v4_ops_translation_policy(0,true,'CI enable translation');
select public.v4_ops_translation_auto_policy(1,true,'CI auto publish');
reset role;
do $test$ begin
 if (select count(*) from v4_ops_private.translation_jobs where state='approved' and publication_mode='automatic')<>1 then raise exception 'unsafe or missing auto publication';end if;
 if public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','zh')->>'title' is distinct from '发现美丽的礼物' then raise exception 'cache not released';end if;
 if public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','fr') is not null then raise exception 'unsafe copy released';end if;
 if has_function_privilege('anon','public.v4_ops_translation_auto_policy(bigint,boolean,text)','EXECUTE') then raise exception 'public policy';end if;
end $test$;
select set_config('ci.hold',(select id::text from v4_ops_private.translation_jobs where lang='zh' and campaign_id='30000000-0000-0000-0000-000000000001'),true);
set local role authenticated;
select public.v4_ops_translation_hold(current_setting('ci.hold')::uuid,2,'CI emergency hold');
reset role;
do $test$ begin
 if public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','zh')->>'blocked' is distinct from 'true' then raise exception 'held copy leaked';end if;
end $test$;
set local role authenticated;
select public.v4_ops_translation_review(current_setting('ci.hold')::uuid,3,'发现精美礼物','探索我们的收藏，找到你喜欢的礼物。','CI human correction');
select public.v4_ops_translation_auto_policy(2,false,'CI disable automatic');
reset role;
do $test$ begin
 if public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','zh')->>'publication_mode' is distinct from 'human' then raise exception 'human correction blocked';end if;
 if (select count(*) from v4_ops_private.translation_publication_audit)<>3 then raise exception 'missing audit';end if;
end $test$;
update public.ads_campaigns set title='Changed' where id='30000000-0000-0000-0000-000000000001';
do $test$ begin if public.v4_reviewed_campaign_translation('30000000-0000-0000-0000-000000000001','zh') is not null then raise exception 'stale copy';end if;end $test$;
rollback;
