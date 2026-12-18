begin;
create temp table original_counts as select (select count(*) from public.v4_offchain_channels) as assets,(select count(*) from public.v4_offchain_orders) as orders;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1","fixture_root":"yes"}',true);
set local role authenticated;
do $f$ begin
 begin perform public.v4_admin_offchain_manual_publish(gen_random_uuid(),'12',true);raise exception 'unsigned publish admitted';exception when insufficient_privilege then null;end;
end $f$;
reset role;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claims','{"fixture_root":"yes","fixture_signed":"yes"}',true);
set local role authenticated;
do $f$ begin
 begin perform public.v4_admin_offchain_manual_publish(gen_random_uuid(),'12',true);raise exception 'nonroot publish admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_offchain_manual_catalog('all','','recent',0);raise exception 'direct authenticated catalog admitted';exception when insufficient_privilege then null;end;
end $f$;
reset role;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"fixture_root":"yes","fixture_signed":"yes"}',true);
set local role authenticated;
do $f$
declare channel uuid:='11111111-1111-4111-8111-111111111111'; grp uuid:='22222222-2222-4222-8222-222222222222'; bot uuid:='33333333-3333-4333-8333-333333333333'; rows jsonb;
begin
 if public.v4_admin_offchain_intake_save(channel,'channel','fixture_manual_channel','','12')<>'saved' or public.v4_admin_offchain_intake_save(grp,'supergroup','fixture_manual_group','','13')<>'saved' or public.v4_admin_offchain_intake_save(bot,'bot','fixture_manual_bot','','14')<>'saved' then raise exception 'fixture intake failed';end if;
 -- This is the independent display path: no Telegram owner, wallet, chat ID or customer proof.
 begin perform public.v4_admin_offchain_manual_publish(channel,'12',false);raise exception 'missing authorization accepted' using errcode='XX000';exception when raise_exception then null;end;
 begin perform public.v4_admin_offchain_manual_publish(channel,'0',true);raise exception 'zero price accepted' using errcode='XX000';exception when raise_exception then null;end;
 if public.v4_admin_offchain_manual_publish(channel,'12',true)<>'published' or public.v4_admin_offchain_manual_publish(grp,'13',true)<>'published' or public.v4_admin_offchain_manual_publish(bot,'14',true)<>'published' then raise exception 'manual publish failed';end if;
 if public.v4_admin_offchain_manual_publish(channel,'12.000',true)<>'published' or public.v4_admin_offchain_manual_publish(channel,'12.5',true)<>'published' then raise exception 'retry or reprice failed';end if;
 rows:=public.v4_admin_offchain_intake_list('channel','fixture_manual_',0)->'items';
 if jsonb_array_length(rows)<>1 or rows->0->>'manual_version'<>'2' or rows->0->>'manual_price_gram'<>'12.5' then raise exception 'versioned admin projection incorrect';end if;
end $f$;
reset role;
set local role service_role;
do $f$ declare rows jsonb;begin
 rows:=public.v4_offchain_manual_catalog('all','fixture_manual_', 'price_asc',0);
 if jsonb_array_length(rows)<>3 or rows->0->>'asset_type'<>'channel' or rows->0->>'price_nano'<>'12500000000' or rows->2->>'asset_type'<>'bot' then raise exception 'public display projection incorrect';end if;
 if exists(select 1 from jsonb_array_elements(rows) x where x ?| array['id','chat_id','owner','authorized_by','verified','seller_telegram_id','paymentEnabled','intake_id']) then raise exception 'private or checkout fields leaked';end if;
 if jsonb_array_length(public.v4_offchain_manual_catalog('bot','fixture_manual_','recent',0))<>1 then raise exception 'bot filter incorrect';end if;
end $f$;
reset role;
-- Global listing emergency pause is retained and hides administrator display.
insert into v4_channel_admin_private.restrictions(scope,expires_at,reason,actor,created_at)
values('listing',null,'fixture manual pause','0744f173-3f36-438f-b265-9cb3be95ad78',clock_timestamp());
set local role service_role;
do $f$ begin
 if jsonb_array_length(public.v4_offchain_manual_catalog('all','fixture_manual_','recent',0))<>0 then raise exception 'global listing pause bypassed';end if;
end $f$;
reset role;
delete from v4_channel_admin_private.restrictions where scope='listing' and reason='fixture manual pause';
set local role authenticated;
do $f$ begin
 if not public.v4_admin_offchain_intake_withdraw('22222222-2222-4222-8222-222222222222') or public.v4_admin_offchain_manual_publish('22222222-2222-4222-8222-222222222222','13',true)<>'unavailable' then raise exception 'withdrawal failed';end if;
end $f$;
reset role;
set local role service_role;
do $f$ begin
 if jsonb_array_length(public.v4_offchain_manual_catalog('all','fixture_manual_','recent',0))<>2 then raise exception 'withdrawn display leaked';end if;
end $f$;
reset role;
do $f$ begin
 if (select count(*) from v4_channel_admin_private.asset_manual_publication)<>4 then raise exception 'publication audit incorrect';end if;
 if (select count(*) from public.v4_offchain_channels)<>(select assets from original_counts) or (select count(*) from public.v4_offchain_orders)<>(select orders from original_counts) then raise exception 'customer or order data modified';end if;
 if public.v4_offchain_group_trade_enabled() or has_table_privilege('authenticated','v4_channel_admin_private.asset_manual_publication','SELECT') or has_table_privilege('service_role','v4_channel_admin_private.asset_manual_publication','SELECT') or has_function_privilege('anon','public.v4_offchain_manual_catalog(text,text,text,integer)','EXECUTE') then raise exception 'trade or direct access expanded';end if;
end $f$;
rollback;
