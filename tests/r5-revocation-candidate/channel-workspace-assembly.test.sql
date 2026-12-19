-- Actual installed channel admin + actual installed workspace functions.
-- Only synthetic native session claims and wallet-proof rows; no device,
-- external identity verification, payment or signature. Roll back every row.
begin;
do $guard$
declare sig text; r text;
begin
 if public.v4_offchain_group_trade_enabled() or not private.v4_offchain_group_admin_ready() then raise exception 'group default gate/readiness';end if;
 foreach sig in array array[
 'public.v4_channel_v2_enroll(uuid,text)','public.v4_channel_v2_payment_context(uuid)','public.v4_channel_v2_prepare_payment(uuid,jsonb)','public.v4_channel_v2_admit_payment(uuid,jsonb)','public.v4_channel_v2_resolution_context(uuid,integer)','public.v4_channel_v2_admit_reviewed_dispatch(uuid,jsonb,text,text,text,bigint,bigint)','public.v4_channel_v2_close_resolution(uuid,jsonb)'
 ] loop
  if to_regprocedure(sig) is null then raise exception 'missing owner-only function %',sig;end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,sig,'EXECUTE') then raise exception 'financial function exposed % %',r,sig;end if;
  end loop;
 end loop;
 if has_function_privilege('authenticated','public.v4_channel_admin_decide_agreement(uuid,boolean,text,uuid)','EXECUTE') or has_function_privilege('authenticated','public.v4_channel_admin_decide_appeal(uuid,uuid,text,text)','EXECUTE') then raise exception 'legacy unbound parent exposed';end if;
end $guard$;
insert into auth.sessions(id,user_id) values
 ('f1000000-0000-4000-8000-000000000011','0744f173-3f36-438f-b265-9cb3be95ad78'),
 ('f1000000-0000-4000-8000-000000000012','f1000000-0000-4000-8000-000000000022'),
 ('f1000000-0000-4000-8000-000000000013','f1000000-0000-4000-8000-000000000023');
insert into v4_ops_private.members(wallet,actor,is_root,display_name,active)
 select wallet,'0744f173-3f36-438f-b265-9cb3be95ad78',true,'Synthetic root',true from v4_ops_private.root_config;
insert into v4_ops_private.members(wallet,actor,display_name,active,scopes) values
 ('0:'||repeat('a',64),'f1000000-0000-4000-8000-000000000022','Synthetic reviewer A',true,array['channels:read','channels:claim','channels:review']),
 ('0:'||repeat('b',64),'f1000000-0000-4000-8000-000000000023','Synthetic reviewer B',true,array['channels:read','channels:claim','channels:review']);
insert into v4_ops_private.sessions(session_id,actor,wallet,revision,expires_at) values
 ('f1000000-0000-4000-8000-000000000012','f1000000-0000-4000-8000-000000000022','0:'||repeat('a',64),1,clock_timestamp()+interval '30 minutes'),
 ('f1000000-0000-4000-8000-000000000013','f1000000-0000-4000-8000-000000000023','0:'||repeat('b',64),1,clock_timestamp()+interval '30 minutes');
insert into v4_ops_private.wallet_proofs(session_id,actor,wallet,wallet_version) select session_id,actor,wallet,'V4R2' from v4_ops_private.sessions;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values
 ('-100990011','990011','fixturechannelone','Fixture channel one'),
 ('-100990012','990012','fixturechanneltwo','Fixture channel two');
insert into public.v4_offchain_orders(id,request_id,chat_id,username,seller_telegram_id,buyer_telegram_id,buyer_wallet,seller_wallet,recipient_username,price_nano) values
 ('f1000000-0000-4000-8000-000000000031',gen_random_uuid(),'-100990011','fixturechannelone','990011','990021','0:'||repeat('c',64),'0:'||repeat('d',64),'buyerone',100),
 ('f1000000-0000-4000-8000-000000000032',gen_random_uuid(),'-100990012','fixturechanneltwo','990012','990022','0:'||repeat('e',64),'0:'||repeat('f',64),'buyertwo',100);
insert into v4_ops_private.tasks(id,module,source_ref,title,priority,state,assignee) values
 ('f1000000-0000-4000-8000-000000000041','channels','fixture:channel:a','Fixture review A',1,'claimed','0:'||repeat('a',64)),
 ('f1000000-0000-4000-8000-000000000042','channels','fixture:channel:b','Fixture review B',1,'claimed','0:'||repeat('b',64));
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"0744f173-3f36-438f-b265-9cb3be95ad78","session_id":"f1000000-0000-4000-8000-000000000011","aal":"aal1","is_anonymous":false}',true);
do $deny$ begin
 begin perform public.v4_channel_admin_snapshot('orders','all','fixture',0);raise exception 'AAL1 root read admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_channel_admin_add_note('f1000000-0000-4000-8000-000000000031',gen_random_uuid(),'Fixture denied');raise exception 'AAL1 note admitted';exception when insufficient_privilege then null;end;
end $deny$;
select set_config('request.jwt.claims','{"sub":"0744f173-3f36-438f-b265-9cb3be95ad78","session_id":"f1000000-0000-4000-8000-000000000011","aal":"aal2","is_anonymous":false}',true);
do $root$ declare req uuid:=gen_random_uuid();begin
 if jsonb_array_length(public.v4_channel_admin_snapshot('orders','all','fixture',0)->'items')<>2 then raise exception 'actual root projection';end if;
 if not public.v4_channel_admin_add_note('f1000000-0000-4000-8000-000000000031',req,'Fixture parent note') then raise exception 'actual root note denied';end if;
 begin perform public.v4_channel_admin_add_note('f1000000-0000-4000-8000-000000000032',req,'Fixture parent note');raise exception 'cross-parent replay accepted';exception when raise_exception then if sqlerrm<>'Request conflict' then raise;end if;end;
 if not public.v4_channel_admin_request_review('f1000000-0000-4000-8000-000000000031','recheck','Fixture order review',gen_random_uuid()) then raise exception 'actual root review denied';end if;
end $root$;
select set_config('request.jwt.claims','{"sub":"f1000000-0000-4000-8000-000000000022","session_id":"f1000000-0000-4000-8000-000000000012","aal":"aal2","is_anonymous":false}',true);
do $staff$ begin
 if not public.v4_ops_task_note('f1000000-0000-4000-8000-000000000041',1,'Fixture own task note') then raise exception 'own task denied';end if;
 if not exists(select 1 from jsonb_array_elements(public.v4_ops_task_history('f1000000-0000-4000-8000-000000000041')) x where x->>'action'='task_note') then raise exception 'own history missing';end if;
 begin perform public.v4_ops_task_history('f1000000-0000-4000-8000-000000000042');raise exception 'other task history leaked';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_task_note('f1000000-0000-4000-8000-000000000042',1,'Fixture other task');raise exception 'other task note accepted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_task_action('f1000000-0000-4000-8000-000000000042',1,'review','Fixture other task',null);raise exception 'other task review accepted';exception when insufficient_privilege then null;end;
 begin perform public.v4_ops_task_note('f1000000-0000-4000-8000-000000000041',1,'Fixture stale revision');raise exception 'stale revision accepted';exception when insufficient_privilege then null;end;
 begin perform public.v4_channel_admin_snapshot('orders','all','',0);raise exception 'workspace staff elevated to channel root';exception when insufficient_privilege then null;end;
end $staff$;
reset role;
update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id='f1000000-0000-4000-8000-000000000011';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"0744f173-3f36-438f-b265-9cb3be95ad78","session_id":"f1000000-0000-4000-8000-000000000011","aal":"aal2","is_anonymous":false}',true);
do $revoked$ begin
 begin perform public.v4_channel_admin_snapshot('orders','all','',0);raise exception 'expired root read admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_channel_admin_add_note('f1000000-0000-4000-8000-000000000031',gen_random_uuid(),'Fixture expired');raise exception 'expired root mutation admitted';exception when insufficient_privilege then null;end;
end $revoked$;
reset role;
do $post$ begin
 if (select count(*) from v4_channel_admin_private.notes)<>1 or (select count(*) from v4_channel_admin_private.review_requests)<>1 or (select revision from v4_ops_private.tasks where id='f1000000-0000-4000-8000-000000000042')<>1 or exists(select 1 from public.v4_offchain_orders where state<>'reserved') then raise exception 'denied operation altered another object';end if;
end $post$;
rollback;
select 'PASS actual integrated root AAL2, staff object isolation, parent replay, native expiry, owner-only money ACL, no financial mutation';
