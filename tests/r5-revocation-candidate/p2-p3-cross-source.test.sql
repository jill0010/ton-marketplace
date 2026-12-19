-- Actual integrated source views and installed candidate role, rollback only.
begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values('-100990099','990099','fixtureledger','Fixture ledger');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano)
values('f1000000-0000-4000-8000-000000000099',gen_random_uuid(),'-100990099','fixtureledger','990099','990100','0:'||repeat('a',64),'0:'||repeat('b',64),'fixturebuyer',100);
insert into public.v4_offchain_delivery(order_id,chat_id,network_global_id,vault,payment_tx_hash,payment_evidence_hash,funded_at,state)
values('f1000000-0000-4000-8000-000000000099','-100990099',-3,'0:'||repeat('c',64),repeat('d',64),repeat('e',64),clock_timestamp(),'disputed');
do $verify$
declare v text;
begin
 if not exists(select 1 from v4_ops_private.attention_sources where module='channels' and source_ref='auto:channel:f1000000-0000-4000-8000-000000000099') then raise exception 'actual channel not projected to workspace';end if;
 if not exists(select 1 from public.v4_channel_order_links where order_id='f1000000-0000-4000-8000-000000000099' and asset_key='telegram:chat:-100990099' and network_global_id=-3) then raise exception 'actual channel not projected to namespaced ledger';end if;
 foreach v in array array['v4_channel_order_links','v4_trade_order_ledger','v4_nft_listing_identity','v4_nft_listing_conflicts'] loop
  if not exists(select 1 from pg_class where oid=to_regclass('public.'||v) and reloptions @> array['security_invoker=true']) or has_table_privilege('anon','public.'||v,'SELECT') or has_table_privilege('authenticated','public.'||v,'SELECT') then raise exception 'unsafe source view %',v;end if;
 end loop;
 if public.v4_offchain_group_trade_enabled() or public.v4_offchain_native_import_enabled() or exists(select 1 from public.v4_spot_rate_cache) then raise exception 'closed fixture gate changed';end if;
 if has_table_privilege('v4_offchain_candidate_operator','public.v4_offchain_orders','INSERT,UPDATE,DELETE') or has_table_privilege('v4_offchain_candidate_operator','public.v4_offchain_delivery','INSERT,UPDATE,DELETE') then raise exception 'candidate can mutate legacy trade';end if;
end $verify$;
set local role v4_offchain_candidate_operator;
do $deny$ begin
 begin perform 1 from public.v4_channel_order_links;raise exception 'candidate ledger scope leak';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
rollback;
select 'PASS actual cross-source channel attention and ledger, asset namespace, invoker views, role isolation and closed gates';

-- Additional real workspace object-scope checks, on synthetic records only.
begin;
insert into auth.sessions(id,user_id,not_after) values
 ('f2000000-0000-4000-8000-000000000011','f2000000-0000-4000-8000-000000000021',clock_timestamp()+interval '30 minutes'),
 ('f2000000-0000-4000-8000-000000000012','f2000000-0000-4000-8000-000000000022',clock_timestamp()+interval '30 minutes');
insert into v4_ops_private.members(wallet,actor,display_name,active,scopes) values
 ('0:'||repeat('a',64),'f2000000-0000-4000-8000-000000000021','Fixture support A',true,array['support:read','support:claim','support:review']),
 ('0:'||repeat('b',64),'f2000000-0000-4000-8000-000000000022','Fixture support B',true,array['support:read','support:claim','support:review']);
insert into v4_ops_private.sessions(session_id,actor,wallet,revision,expires_at) values
 ('f2000000-0000-4000-8000-000000000011','f2000000-0000-4000-8000-000000000021','0:'||repeat('a',64),1,clock_timestamp()+interval '30 minutes'),
 ('f2000000-0000-4000-8000-000000000012','f2000000-0000-4000-8000-000000000022','0:'||repeat('b',64),1,clock_timestamp()+interval '30 minutes');
insert into v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version)
 select session_id,actor,wallet,'V4R2' from v4_ops_private.sessions where session_id in ('f2000000-0000-4000-8000-000000000011','f2000000-0000-4000-8000-000000000012');
insert into v4_ops_private.tasks(id,module,source_ref,title,priority,state,assignee) values
 ('f2000000-0000-4000-8000-000000000031','support','fixture:support:a','Fixture support A',1,'claimed','0:'||repeat('a',64)),
 ('f2000000-0000-4000-8000-000000000032','support','fixture:support:b','Fixture support B',1,'claimed','0:'||repeat('b',64)),
 ('f2000000-0000-4000-8000-000000000033','channels','fixture:channel:scope','Fixture channel scope',1,'claimed','0:'||repeat('a',64));
insert into v4_ops_private.support_tickets(id,telegram_id,category,task_id) values
 ('f2000000-0000-4000-8000-000000000041','990201','account','f2000000-0000-4000-8000-000000000031'),
 ('f2000000-0000-4000-8000-000000000042','990202','trade','f2000000-0000-4000-8000-000000000032');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f2000000-0000-4000-8000-000000000021","session_id":"f2000000-0000-4000-8000-000000000011","aal":"aal2","is_anonymous":false}',true);
do $scope$
declare a uuid:='f2000000-0000-4000-8000-000000000031';b uuid:='f2000000-0000-4000-8000-000000000032';c uuid:='f2000000-0000-4000-8000-000000000033';d jsonb;
begin
 d:=public.v4_ops_support_detail(a,1);
 if d->>'id' is distinct from 'f2000000-0000-4000-8000-000000000041' or d ? 'telegram_id' then raise exception 'own support projection incorrect';end if;
 begin perform public.v4_ops_support_detail(b,1);raise exception 'foreign support detail admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_support_resolve(b,1,'Fixture foreign response');raise exception 'foreign support mutation admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_support_detail(a,2);raise exception 'stale support detail admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_support_resolve(a,2,'Fixture stale response');raise exception 'stale support mutation admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_support_detail(c,1);raise exception 'cross-module support access admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_task_note(c,1,'Fixture cross-module note');raise exception 'cross-module note admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_business_detail(b,1);raise exception 'foreign business detail admitted';exception when insufficient_privilege then null;end;
 if not public.v4_ops_support_resolve(a,1,'Fixture response only') then raise exception 'own support response denied';end if;
 begin perform public.v4_ops_support_resolve(a,1,'Fixture replay response');raise exception 'support replay admitted';exception when insufficient_privilege then null;end;
end $scope$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f2000000-0000-4000-8000-000000000012';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f2000000-0000-4000-8000-000000000022","session_id":"f2000000-0000-4000-8000-000000000012","aal":"aal2","is_anonymous":false}',true);
do $expiry$ begin
 begin perform public.v4_ops_support_detail('f2000000-0000-4000-8000-000000000032',1);raise exception 'expired support read admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_support_resolve('f2000000-0000-4000-8000-000000000032',1,'Fixture expired response');raise exception 'expired support mutation admitted';exception when insufficient_privilege then null;end;
end $expiry$;
reset role;
do $post$ begin
 if (select response from v4_ops_private.support_tickets where id='f2000000-0000-4000-8000-000000000041') is distinct from 'Fixture response only'
 or exists(select 1 from v4_ops_private.support_tickets where id='f2000000-0000-4000-8000-000000000042' and response is not null)
 or (select revision from v4_ops_private.tasks where id='f2000000-0000-4000-8000-000000000032')<>1
 or (select revision from v4_ops_private.tasks where id='f2000000-0000-4000-8000-000000000033')<>1 then raise exception 'denied operation changed object';end if;
end $post$;
rollback;
select 'PASS integrated support and business RPC object scope: own access, foreign objects, cross-module, revision, replay, native expiry and no denied mutations';

-- Rehearse fail-closed legacy OAuth write shutdown against the actual integrated
-- business tables, only after historical regressions. Not an operational
-- cutover: existing invoker dependencies and live callers still need migration.
begin;
revoke execute on function public.v4_telegram_login_start(uuid,uuid,text,text,text),public.v4_telegram_login_claim(uuid,uuid,text),public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text),public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text),public.v4_telegram_login_logout(uuid,uuid) from public,anon,authenticated,service_role;
revoke insert,update,delete,truncate on public.v4_telegram_login_challenges,public.v4_telegram_identities from public,anon,authenticated,service_role;
do $acl$
declare r text;f text;t text;
begin
 foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
  foreach f in array array['public.v4_telegram_login_start(uuid,uuid,text,text,text)','public.v4_telegram_login_claim(uuid,uuid,text)','public.v4_telegram_login_finish(uuid,uuid,text,text,text,text,text)','public.v4_telegram_login_finish_profile(uuid,uuid,text,text,text,text,text,text)','public.v4_telegram_login_logout(uuid,uuid)'] loop
   if has_function_privilege(r,f,'EXECUTE') then raise exception 'legacy OAuth execute remains: % %',r,f;end if;
  end loop;
  foreach t in array array['public.v4_telegram_login_challenges','public.v4_telegram_identities'] loop
   if has_table_privilege(r,t,'INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'legacy OAuth direct write remains: % %',r,t;end if;
  end loop;
 end loop;
end $acl$;
set local role service_role;
do $denials$ begin
 begin perform public.v4_telegram_login_start(null,null,null,null,null);raise exception 'legacy start callable';exception when insufficient_privilege then null;end;
 begin perform public.v4_telegram_login_claim(null,null,null);raise exception 'legacy claim callable';exception when insufficient_privilege then null;end;
 begin perform public.v4_telegram_login_finish(null,null,null,null,null,null,null);raise exception 'legacy finish callable';exception when insufficient_privilege then null;end;
 begin perform public.v4_telegram_login_finish_profile(null,null,null,null,null,null,null,null);raise exception 'legacy profile callable';exception when insufficient_privilege then null;end;
 begin perform public.v4_telegram_login_logout(null,null);raise exception 'legacy logout callable';exception when insufficient_privilege then null;end;
 begin update public.v4_telegram_identities set verified_at=clock_timestamp() where false;raise exception 'legacy direct identity write callable';exception when insufficient_privilege then null;end;
 begin delete from public.v4_telegram_login_challenges where false;raise exception 'legacy direct challenge write callable';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_create_order_candidate(null,null,null);raise exception 'service can create candidate';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_reconcile_order_candidate(null,null,false);raise exception 'service can reconcile candidate';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_prepare_candidate_notice(null,null,null,null);raise exception 'service can prepare candidate notice';exception when insufficient_privilege then null;end;
end $denials$;
reset role;
set local role v4_offchain_candidate_operator;
do $operator$ begin
 begin perform public.v4_telegram_login_finish_profile(null,null,null,null,null,null,null,null);raise exception 'candidate operator can write OAuth';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_claim_payment_attempt(null,null,null,null,null,null,null);raise exception 'candidate operator can claim upstream attempt';exception when insufficient_privilege then null;end;
end $operator$;
reset role;
rollback;
select 'PASS actual integrated rollback-only OAuth shutdown rehearsal and candidate service/operator execution denials';
