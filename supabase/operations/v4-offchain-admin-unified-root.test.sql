begin;
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
set local role authenticated;
do $f$ begin
 begin perform public.v4_channel_admin_snapshot('channels','all','',0);raise exception 'unbound root admitted';exception when insufficient_privilege then null;end;
end $f$;
reset role;
select set_config('request.jwt.claims','{"aal":"aal1","fixture_root":"yes"}',true);
set local role authenticated;
do $f$ begin
 if jsonb_typeof(public.v4_channel_admin_snapshot('channels','all','',0)->'items') is distinct from 'array' then raise exception 'root read failed';end if;
 begin perform public.v4_channel_admin_set_restriction('listing','restrict',0,'fixture unsigned',gen_random_uuid());raise exception 'unsigned mutation admitted';exception when insufficient_privilege then null;end;
end $f$;
reset role;
select set_config('request.jwt.claims','{"aal":"aal1","fixture_root":"yes","fixture_signed":"yes"}',true);
set local role authenticated;
do $f$ begin
 if not public.v4_channel_admin_set_restriction('listing','restrict',0,'fixture signed',gen_random_uuid()) then raise exception 'signed mutation rejected';end if;
 if not public.v4_channel_admin_set_restriction('listing','release',0,'fixture release',gen_random_uuid()) then raise exception 'signed release rejected';end if;
end $f$;
reset role;
-- A signed AAL1 root still cannot satisfy the old financial MFA guard.
do $f$ begin
 begin perform v4_channel_admin_private.require_aal2();raise exception 'financial MFA relaxed';exception when insufficient_privilege then null;end;
 if not private.v4_offchain_group_admin_ready() or public.v4_offchain_group_trade_enabled() then raise exception 'group readiness or default gate incorrect';end if;
 if has_function_privilege('anon','public.v4_channel_admin_snapshot(text,text,text,integer)','EXECUTE') then raise exception 'public admin grant';end if;
end $f$;
rollback;
