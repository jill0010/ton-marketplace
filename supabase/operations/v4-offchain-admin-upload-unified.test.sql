begin;
-- Integration fixtures only: no real owners or orders.
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,chat_type,state,price_nano,payout_wallet)
values('-100999081001','987650081001','unified_fixture_customer','Customer','channel','listed',20000000000,'0:'||repeat('a',64));
select set_config('request.jwt.claim.sub','0744f173-3f36-438f-b265-9cb3be95ad78',true);
select set_config('request.jwt.claims','{"fixture_root":"yes","fixture_signed":"yes"}',true);
set local role authenticated;
do $f$ declare id uuid:='11111111-1111-4111-8111-111111111112'; bot uuid:='11111111-1111-4111-8111-111111111113';begin
 if public.v4_admin_offchain_intake_save(id,'supergroup','unified_fixture_manual','Manual group','101')<>'saved' then raise exception 'manual intake failed';end if;
 if public.v4_admin_offchain_manual_publish(id,'101',true)<>'published' then raise exception 'legacy publication failed';end if;
 begin perform public.v4_admin_offchain_manual_publish_verified(id,'101',true,false);raise exception 'false attestation accepted' using errcode='XX000';exception when raise_exception then null;end;
 if public.v4_admin_offchain_intake_save(bot,'bot','unified_fixture_bot','','30')<>'saved' or public.v4_admin_offchain_manual_publish_verified(bot,'30',true,true)<>'published' then raise exception 'signed publication failed';end if;
end $f$;
reset role;
set local role service_role;
do $f$ declare j jsonb; rows jsonb;begin
 j:=public.v4_offchain_unified_catalog('all','unified_fixture_','price_asc',0);rows:=j->'items';
 if (j->>'matched')::int<>3 or (j->>'total')::int<3 or jsonb_array_length(rows)<>3 then raise exception 'unified count incorrect';end if;
 if rows->0->>'source'<>'customer' or rows->0->>'chat_id'<>'-100999081001' or rows->0->>'ownership_verified'<>'true' or public.v4_offchain_catalog('-100999081001',0)->0->>'chat_id'<>'-100999081001' then raise exception 'customer catalog changed';end if;
 if rows->1->>'chat_type'<>'bot' or rows->1->>'ownership_verified'<>'true' or rows->2->>'source'<>'manual' or rows->2->>'ownership_verified'<>'false' then raise exception 'signed and legacy status or global sorting incorrect';end if;
 if public.v4_offchain_manual_detail('unified_fixture_manual')->0->>'ownership_verified' is distinct from 'false' or public.v4_offchain_manual_detail('unified_fixture_bot')->0->>'ownership_verified' is distinct from 'true' then raise exception 'manual detail attestation incorrect';end if;
 if public.v4_offchain_manual_detail('unified_fixture_')<>'[]'::jsonb or public.v4_offchain_manual_detail('unified_fixture_customer')<>'[]'::jsonb or public.v4_offchain_manual_detail('invalid!')<>'[]'::jsonb then raise exception 'manual detail is not exact or crossed source';end if;
 if (public.v4_offchain_manual_detail('unified_fixture_bot')->0) ?| array['chat_id','id','intake_id','authorized_by','seller_telegram_id','payout_wallet','title','checked_at','published_at'] then raise exception 'manual detail private fields leaked';end if;

 if exists(select 1 from jsonb_array_elements(rows) x where x->>'source'='manual' and (x ?| array['chat_id','id','intake_id','authorized_by','seller_telegram_id','payout_wallet'] or x->>'reserved'<>'false')) then raise exception 'manual checkout or private fields leaked';end if;
 if (public.v4_offchain_unified_catalog('supergroup','unified_fixture_','recent',0)->>'matched')::int<>1 or (public.v4_offchain_unified_catalog('bot','unified_fixture_','recent',0)->>'matched')::int<>1 then raise exception 'unified type filter incorrect';end if;
 if public.v4_offchain_unified_catalog('all','unified_fixture_','price_desc',0)->'items'->0->>'username'<>'unified_fixture_manual' then raise exception 'descending sort incorrect';end if;
end $f$;
reset role;
select set_config('request.jwt.claims','{"fixture_root":"yes"}',true);
set local role authenticated;
do $f$ begin
 begin perform public.v4_admin_offchain_manual_publish_verified('11111111-1111-4111-8111-111111111112','101',true,true);raise exception 'unsigned attestation admitted';exception when insufficient_privilege then null;end;
end $f$;
reset role;
select set_config('request.jwt.claims','{"fixture_root":"yes","fixture_signed":"yes"}',true);
set local role authenticated;
do $f$ declare id uuid:='11111111-1111-4111-8111-111111111112'; j jsonb;begin
 if public.v4_admin_offchain_manual_publish_verified(id,'101',true,true)<>'published' or public.v4_admin_offchain_manual_publish_verified(id,'101',true,true)<>'published' then raise exception 'signed confirmation failed';end if;
 j:=public.v4_admin_offchain_intake_list('supergroup','unified_fixture_manual',0)->'items'->0;
 if j->>'manual_version'<>'2' or j->>'manual_ownership_confirmed'<>'true' then raise exception 'legacy revision not upgraded via a real signature';end if;
 for i in 1..50 loop
  declare a uuid:=gen_random_uuid();begin
   if public.v4_admin_offchain_intake_save(a,'bot','unified_fixture_extra_'||i,'','200')<>'saved' or public.v4_admin_offchain_manual_publish_verified(a,'200',true,true)<>'published' then raise exception 'page fixture failed';end if;
  end;
 end loop;
end $f$;
reset role;
set local role service_role;
do $f$ declare j jsonb;begin
 j:=public.v4_offchain_unified_catalog('all','unified_fixture_','price_asc',0);
 if (j->>'matched')::int<>53 or jsonb_array_length(j->'items')<>50 or j->'items'->2->>'ownership_verified'<>'true' then raise exception 'page one or confirmation incorrect';end if;
 if public.v4_offchain_manual_detail('unified_fixture_manual')->0->>'ownership_verified' is distinct from 'true' or public.v4_offchain_manual_detail('unified_fixture_manual')->0->>'price_nano' is distinct from '101000000000' then raise exception 'manual detail failed after real signed confirmation';end if;
 if jsonb_array_length(public.v4_offchain_manual_detail('unified_fixture_extra_1'))<>1 or jsonb_array_length(public.v4_offchain_manual_detail('unified_fixture_extra_10'))<>1 then raise exception 'manual exact lookup failed across pagination';end if;

 j:=public.v4_offchain_unified_catalog('all','unified_fixture_','price_asc',50);
 if (j->>'matched')::int<>53 or jsonb_array_length(j->'items')<>3 then raise exception 'page two incorrect';end if;
end $f$;
reset role;
set local role authenticated;
do $f$ begin
 if not public.v4_admin_offchain_intake_withdraw('11111111-1111-4111-8111-111111111112') then raise exception 'withdrawal failed';end if;
end $f$;
reset role;
set local role service_role;
do $f$ begin
 if (public.v4_offchain_unified_catalog('supergroup','unified_fixture_','recent',0)->>'matched')::int<>0 then raise exception 'withdrawn listing leaked';end if;
 if public.v4_offchain_manual_detail('unified_fixture_manual')<>'[]'::jsonb then raise exception 'withdrawn manual detail leaked';end if;
 if has_function_privilege('anon','public.v4_offchain_manual_detail(text)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_manual_detail(text)','EXECUTE') or not has_function_privilege('service_role','public.v4_offchain_manual_detail(text)','EXECUTE') then raise exception 'manual detail role boundary incorrect';end if;

 if public.v4_offchain_group_trade_enabled() then raise exception 'group trading enabled';end if;
 if has_function_privilege('anon','public.v4_offchain_unified_catalog(text,text,text,integer)','EXECUTE') or has_function_privilege('authenticated','public.v4_offchain_unified_catalog(text,text,text,integer)','EXECUTE') or has_function_privilege('service_role','public.v4_admin_offchain_manual_publish_verified(uuid,text,boolean,boolean)','EXECUTE') then raise exception 'public or service mutation grant';end if;
end $f$;
reset role;
rollback;
