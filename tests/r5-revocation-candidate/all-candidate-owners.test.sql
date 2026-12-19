-- Executed after actual isolated assembly and before emergency stop.
begin;
create temp table r5_expected_owner(sig text primary key,owner_name text not null);
insert into r5_expected_owner values
 ('v4_channel_admin_private.r5_auth_session_live(uuid,uuid)','r5_native_owner'),
 ('v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz)','r5_native_owner'),
 ('public.r5_lookup_live_identity(uuid,uuid)','r5_native_owner'),
 ('public.r5_oauth_claim(uuid,uuid,text)','r5_claim_owner'),
 ('public.r5_oauth_start(uuid,uuid,text,text,text)','r5_oauth_lifecycle_owner'),
 ('public.r5_oauth_finish_profile(uuid,uuid,text,text,text,text,text,text)','r5_oauth_lifecycle_owner'),
 ('public.r5_oauth_logout(uuid,uuid,text,timestamptz)','r5_oauth_lifecycle_owner'),
 ('public.r5_register_verified_wallet_session(uuid,uuid,text,timestamptz)','r5_wallet_lifecycle_owner'),
 ('public.r5_wallet_session_state(uuid,uuid,text,timestamptz)','r5_wallet_lifecycle_owner'),
 ('public.r5_issue_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','r5_wallet_lifecycle_owner'),
 ('public.v4_offchain_consume_test_wallet_challenge(uuid,uuid,text,timestamptz,text,text,bigint)','r5_wallet_lifecycle_owner'),
 ('public.r5_revoke_test_wallet_attempt(uuid,uuid,text,timestamptz,text)','r5_wallet_lifecycle_owner'),
 ('public.r5_close_wallet_session(uuid,uuid,text,timestamptz)','r5_wallet_lifecycle_owner'),
 ('public.r5_test_wallet_attempt_valid(uuid,uuid,text,timestamptz,text)','r5_wallet_lifecycle_owner'),
 ('r5_asset_order_review.admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text)','r5_telegram_order_owner'),
 ('r5_asset_order_review.admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)','r5_nft_order_owner'),
 ('r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)','r5_nft_admit_owner');
do $audit$
declare r text; entry record;
begin
 if (select count(*) from r5_expected_owner)<>17 then raise exception 'owner manifest count';end if;
 for r in select distinct owner_name from r5_expected_owner loop
  if not exists(select 1 from pg_roles where rolname=r and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit) then raise exception 'unsafe owner %',r;end if;
  if exists(select 1 from pg_auth_members m join pg_roles p on p.oid=m.roleid join pg_roles q on q.oid=m.member where p.rolname=r or q.rolname=r) then raise exception 'owner membership %',r;end if;
  if has_schema_privilege(r,'public','CREATE') or has_schema_privilege(r,'v4_channel_admin_private','CREATE') or has_schema_privilege(r,'auth','CREATE') or has_schema_privilege(r,'r5_asset_order_review','CREATE') or has_schema_privilege(r,'r5_listing_review','CREATE') then raise exception 'schema creation %',r;end if;
 end loop;
 for entry in select e.sig,e.owner_name,p.proowner,p.prosecdef,p.proconfig from r5_expected_owner e left join pg_proc p on p.oid=to_regprocedure(e.sig) loop
  if entry.proowner::regrole::text is distinct from entry.owner_name or entry.prosecdef is distinct from true or not coalesce(entry.proconfig @> array['search_path=""'],false) then raise exception 'owner/function config %',entry.sig;end if;
 end loop;
 if has_function_privilege('service_role','v4_channel_admin_private.r5_auth_session_live(uuid,uuid)','EXECUTE') or has_function_privilege('service_role','v4_channel_admin_private.eligibility_session_exists(uuid,uuid,text,timestamptz)','EXECUTE') then raise exception 'direct helper grant';end if;
 if has_table_privilege('r5_wallet_lifecycle_owner','public.v4_offchain_test_wallet_proofs','UPDATE,DELETE') or has_table_privilege('r5_oauth_lifecycle_owner','public.v4_offchain_test_wallet_proofs','INSERT,UPDATE,DELETE') or has_table_privilege('r5_nft_order_owner','r5_listing_review.proofs','INSERT,UPDATE,DELETE') or has_table_privilege('r5_telegram_order_owner','r5_listing_review.proofs','INSERT,UPDATE,DELETE') then raise exception 'cross-owner proof mutation';end if;
end $audit$;
insert into auth.sessions(id,user_id) values('00000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000091');
insert into r5_asset_order_review.orders(id,adapter,kind,asset_id,actor,session_id,revision,action,open,wallet,collection,item_index,terms_hash) values('00000000-0000-4000-8000-000000000093','nft','gift','0:'||repeat('b',64),'00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000092',1,'review_listing',true,'0:'||repeat('a',64),'0:'||repeat('c',64),1,repeat('d',64));
set local role r5_native_owner;
do $deny$
begin
 if not v4_channel_admin_private.r5_auth_session_live('00000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000092') then raise exception 'native owner cannot lock';end if;
 begin update auth.sessions set not_after=clock_timestamp() where id='00000000-0000-4000-8000-000000000092';raise exception 'native expiry write allowed';exception when insufficient_privilege then null;end;
 begin delete from auth.sessions where id='00000000-0000-4000-8000-000000000092';raise exception 'native delete allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
set local role r5_nft_order_owner;
do $deny$
begin
 perform 1 from r5_asset_order_review.orders where id='00000000-0000-4000-8000-000000000093' for update;
 if not found then raise exception 'order owner cannot lock';end if;
 begin update r5_asset_order_review.orders set open=false where id='00000000-0000-4000-8000-000000000093';raise exception 'parent write allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
set local role r5_wallet_lifecycle_owner;
do $deny$
begin
 begin update public.v4_offchain_test_wallet_proofs set wallet='0:'||repeat('0',64);raise exception 'proof rewrite allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
set local role r5_oauth_lifecycle_owner;
do $deny$
begin
 begin delete from public.v4_offchain_test_wallet_proofs;raise exception 'OAuth proof deletion allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
rollback;
select 'PASS 17 definer functions assigned to seven restricted owners; actual native and parent lock-only RLS rejects writes';
