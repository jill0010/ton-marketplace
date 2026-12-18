begin;
-- Disposable group_install DB only, no production fixtures.
create temp table intake_before as select count(*) as n from public.v4_offchain_channels;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1","fixture_root":"yes"}',true);
set local role authenticated;
do $f$ begin
 if jsonb_typeof(public.v4_admin_offchain_intake_list('all','',0)->'items') is distinct from 'array' then raise exception 'root read failed';end if;
 begin perform public.v4_admin_offchain_intake_save(gen_random_uuid(),'bot','fixture_bot','','12');raise exception 'unsigned write admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_admin_offchain_intake_withdraw(gen_random_uuid());raise exception 'unsigned withdraw admitted';exception when insufficient_privilege then null;end;
 begin perform count(*) from v4_channel_admin_private.asset_intake;raise exception 'direct table read allowed';exception when insufficient_privilege then null;end;
end $f$;
reset role;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claims','{"fixture_root":"yes","fixture_signed":"yes"}',true);
set local role authenticated;
do $f$ begin
 begin perform public.v4_admin_offchain_intake_list('all','',0);raise exception 'nonroot read admitted';exception when insufficient_privilege then null;end;
 begin perform public.v4_admin_offchain_intake_save(gen_random_uuid(),'channel','fixture_bad','','');raise exception 'nonroot write admitted';exception when insufficient_privilege then null;end;
end $f$;
reset role;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"fixture_root":"yes","fixture_signed":"yes"}',true);
set local role authenticated;
do $f$
declare request uuid:='11111111-1111-4111-8111-111111111111'; group_request uuid:='22222222-2222-4222-8222-222222222222'; bot_request uuid:='33333333-3333-4333-8333-333333333333'; rows jsonb;
begin
 if public.v4_admin_offchain_intake_save(request,'channel','Fixture_Channel','频道','12.5')<>'saved' then raise exception 'channel intake failed';end if;
 if public.v4_admin_offchain_intake_save(request,'channel','fixture_channel','频道','12.5')<>'saved' then raise exception 'idempotency failed';end if;
 if public.v4_admin_offchain_intake_save(group_request,'supergroup','fixture_group','','')<>'saved' then raise exception 'group intake failed';end if;
 if public.v4_admin_offchain_intake_save(bot_request,'bot','fixture_bot','','1')<>'saved' then raise exception 'bot intake failed';end if;
 if public.v4_admin_offchain_intake_save(gen_random_uuid(),'bot','fixture_channel','','3')<>'duplicate' then raise exception 'cross-type duplicate admitted';end if;
 if public.v4_admin_offchain_intake_save(gen_random_uuid(),'channel','fixture_channel','','3')<>'duplicate' then raise exception 'duplicate admitted';end if;
 rows:=public.v4_admin_offchain_intake_list('all','fixture_',0)->'items';
 if jsonb_array_length(rows)<>3 then raise exception 'incorrect row count';end if;
 rows:=public.v4_admin_offchain_intake_list('bot','',0)->'items';
 if jsonb_array_length(rows)<>1 or rows->0->>'username'<>'fixture_bot' or (rows->0->>'same_name_records')::integer<>0 then raise exception 'bot filter incorrect';end if;
 if not public.v4_admin_offchain_intake_withdraw(group_request) then raise exception 'withdraw failed';end if;
 if not public.v4_admin_offchain_intake_withdraw(group_request) then raise exception 'withdraw retry failed';end if;
 if public.v4_admin_offchain_intake_save(gen_random_uuid(),'supergroup','fixture_group','','')<>'saved' then raise exception 'withdrawn intake should permit new registration';end if;
 rows:=public.v4_admin_offchain_intake_list('supergroup','fixture_group',0)->'items';
 if jsonb_array_length(rows)<>2 or (select count(*) from jsonb_array_elements(rows) r where r->>'withdrawn_at' is not null)<>1 then raise exception 'withdrawal audit lost';end if;
 -- Confirm each invalid input throws; do not accept our own fixture failure as expected rejection.
 begin perform public.v4_admin_offchain_intake_save(gen_random_uuid(),'gift','bad','','');raise exception 'accepted invalid type' using errcode='XX000';exception when raise_exception then null;end;
 begin perform public.v4_admin_offchain_intake_save(gen_random_uuid(),'bot','bad/path','','');raise exception 'accepted invalid username' using errcode='XX000';exception when raise_exception then null;end;
 begin perform public.v4_admin_offchain_intake_save(gen_random_uuid(),'bot','bad','','-1');raise exception 'accepted invalid price' using errcode='XX000';exception when raise_exception then null;end;
 begin perform public.v4_admin_offchain_intake_save(request,'channel','fixture_channel','changed','12.5');raise exception 'accepted request conflict' using errcode='XX000';exception when raise_exception then null;end;
end $f$;
reset role;
do $f$ begin
 if (select count(*) from public.v4_offchain_channels)<>(select n from intake_before) then raise exception 'canonical assets changed';end if;
 if not exists(select 1 from v4_channel_admin_private.asset_intake where id='33333333-3333-4333-8333-333333333333' and asset_type='bot' and created_by='0744f173-3f36-438f-b265-9cb3be95ad78') then raise exception 'bot draft evidence absent';end if;
 if has_table_privilege('anon','v4_channel_admin_private.asset_intake','SELECT') or has_table_privilege('authenticated','v4_channel_admin_private.asset_intake','INSERT') or has_table_privilege('service_role','v4_channel_admin_private.asset_intake','SELECT') then raise exception 'intake direct access grant';end if;
 if has_function_privilege('anon','public.v4_admin_offchain_intake_save(uuid,text,text,text,text)','EXECUTE') or has_function_privilege('service_role','public.v4_admin_offchain_intake_list(text,text,integer)','EXECUTE') then raise exception 'unexpected intake RPC grant';end if;
 -- No trading functionality was introduced.
 if public.v4_offchain_group_trade_enabled() then raise exception 'group trade gate changed';end if;
end $f$;
rollback;
