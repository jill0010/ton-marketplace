begin;
insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title) values
 ('-100999003101','999003101','p31registry_a','P3 registry A'),
 ('-100999003102','999003101','p31registry_b','P3 registry B');
do $fn$ begin
 if not (select relrowsecurity from pg_class where oid='public.v4_offchain_admission_registry'::regclass) then raise exception 'RLS absent';end if;
 if has_table_privilege('anon','public.v4_offchain_admission_registry','SELECT') or has_table_privilege('authenticated','public.v4_offchain_admission_registry','INSERT')
 or has_function_privilege('anon','public.v4_offchain_register_admission_candidate(text,integer,text,text,text,text)','EXECUTE')
 or has_function_privilege('authenticated','public.v4_offchain_register_admission_candidate(text,integer,text,text,text,text)','EXECUTE')
 or has_table_privilege('service_role','public.v4_offchain_admission_registry','UPDATE')
 or has_table_privilege('service_role','public.v4_offchain_admission_registry','DELETE')
 or has_table_privilege('service_role','public.v4_offchain_admission_registry','TRUNCATE')
 then raise exception 'Excess registry permission'; end if;
end $fn$;
set local role service_role;
do $fn$ declare j jsonb; begin
 j:=public.v4_offchain_register_admission_candidate('-100999003101',-3,repeat('a',64),'0:'||repeat('b',64),repeat('c',64),repeat('d',64));
 if j is distinct from '{"status":"registered","may_deploy":false,"may_sign":false,"may_broadcast":false,"payment_enabled":false}'::jsonb then raise exception 'Registration failed: %',j;end if;
 if public.v4_offchain_register_admission_candidate('-100999003101',-3,repeat('a',64),'0:'||repeat('b',64),repeat('c',64),repeat('d',64))->>'status'<>'matched' then raise exception 'Retry not idempotent';end if;
 if public.v4_offchain_register_admission_candidate('-100999003101',-3,repeat('e',64),'0:'||repeat('f',64),repeat('c',64),repeat('d',64))->>'status'<>'conflict' then raise exception 'Namespace rotation bypass';end if;
 if public.v4_offchain_register_admission_candidate('-100999003101',-3,repeat('a',64),'0:'||repeat('b',64),repeat('e',64),repeat('d',64))->>'status'<>'conflict' then raise exception 'Code change bypass';end if;
 if public.v4_offchain_register_admission_candidate('-100999003102',-3,repeat('a',64),'0:'||repeat('f',64),repeat('c',64),repeat('d',64))->>'status'<>'conflict' then raise exception 'Duplicate asset commitment';end if;
 if public.v4_offchain_register_admission_candidate('-100999003102',-3,repeat('e',64),'0:'||repeat('b',64),repeat('c',64),repeat('d',64))->>'status'<>'conflict' then raise exception 'Duplicate address';end if;
 begin
  perform public.v4_offchain_register_admission_candidate('-100999003102',-239,repeat('e',64),'0:'||repeat('f',64),repeat('c',64),repeat('d',64));
  raise exception 'Mainnet incorrectly accepted' using errcode='ZX001';
 exception when raise_exception then null; end;
 begin
  update public.v4_offchain_admission_registry set code_hash=repeat('e',64);
  raise exception 'Registry mutable' using errcode='ZX001';
 exception when insufficient_privilege then null;end;
 if public.v4_offchain_register_admission_candidate('-100999003102',-3,repeat('e',64),'0:'||repeat('f',64),repeat('c',64),repeat('d',64))->>'status'<>'registered' then raise exception 'Unrelated asset blocked';end if;
 if (select count(*) from public.v4_offchain_admission_registry where chat_id in ('-100999003101','-100999003102'))<>2 then raise exception 'Unexpected row count';end if;
end $fn$;
reset role;
update public.v4_offchain_channels set username='p31registry_renamed',seller_telegram_id='999003102',state='delisted' where chat_id='-100999003101';
set local role service_role;
do $fn$ begin
 if public.v4_offchain_register_admission_candidate('-100999003101',-3,repeat('a',64),'0:'||repeat('b',64),repeat('c',64),repeat('d',64))->>'status'<>'matched' then raise exception 'Listing change broke identity';end if;
end $fn$;
reset role;
-- PostgreSQL can report ON DELETE RESTRICT as SQLSTATE 23001 rather
-- than 23503. Only the exact registry constraint is an expected rejection.
do $fn$ declare violated_constraint text; begin
 begin
  delete from public.v4_offchain_channels where chat_id='-100999003101';
  raise exception 'Chat deletion bypass' using errcode='ZX001';
 exception when restrict_violation or foreign_key_violation then
  get stacked diagnostics violated_constraint = CONSTRAINT_NAME;
  if violated_constraint is distinct from 'v4_offchain_admission_registry_chat_id_fkey' then raise;end if;
 end;
 if not exists(select 1 from public.v4_offchain_channels where chat_id='-100999003101')
 or not exists(select 1 from public.v4_offchain_admission_registry where chat_id='-100999003101' and asset_commitment=repeat('a',64) and admission_address='0:'||repeat('b',64))
 then raise exception 'Registry deletion protection lost';end if;
end $fn$;
rollback;
