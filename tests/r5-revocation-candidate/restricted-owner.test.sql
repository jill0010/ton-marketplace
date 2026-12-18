-- Verify role attributes, effective privileges, actual denial and no direct application membership.
begin;
do $audit$
declare r text;
begin
 foreach r in array array['r5_claim_owner','r5_nft_admit_owner'] loop
  if not exists(select 1 from pg_roles where rolname=r and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication and not rolinherit) then raise exception 'unsafe owner %',r;end if;
  if exists(select 1 from pg_auth_members m join pg_roles p on p.oid=m.roleid join pg_roles q on q.oid=m.member where p.rolname=r or q.rolname=r) then raise exception 'owner membership %',r;end if;
  if has_schema_privilege(r,'v4_channel_admin_private','CREATE') or has_table_privilege(r,'auth.sessions','INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'owner native write %',r;end if;
 end loop;
 if (select proowner::regrole::text from pg_proc where oid='public.r5_oauth_claim(uuid,uuid,text)'::regprocedure)<>'r5_claim_owner' or
 (select proowner::regrole::text from pg_proc where oid='r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)'::regprocedure)<>'r5_nft_admit_owner' then raise exception 'wrong owner';end if;
 if not has_column_privilege('r5_claim_owner','public.v4_telegram_login_challenges','claimed_at','UPDATE') or has_column_privilege('r5_claim_owner','public.v4_telegram_login_challenges','state','UPDATE') or has_table_privilege('r5_claim_owner','public.v4_telegram_identities','SELECT,INSERT,UPDATE,DELETE') then raise exception 'claim scope';end if;
 if not has_column_privilege('r5_nft_admit_owner','r5_listing_review.proofs','consumed_at','UPDATE') or has_column_privilege('r5_nft_admit_owner','r5_listing_review.proofs','wallet','UPDATE') or has_table_privilege('r5_nft_admit_owner','r5_listing_review.proofs','INSERT,DELETE') or has_table_privilege('r5_nft_admit_owner','r5_listing_review.admissions','UPDATE,DELETE') then raise exception 'NFT owner scope';end if;
 if has_function_privilege('service_role','r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)','EXECUTE') then raise exception 'direct NFT grant';end if;
end $audit$;
set local role r5_claim_owner;
do $deny$
begin
 begin update public.v4_telegram_login_challenges set state=repeat('X',43);raise exception 'state write allowed';exception when insufficient_privilege then null;end;
 begin delete from public.v4_telegram_identities;raise exception 'identity delete allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
set local role r5_nft_admit_owner;
do $deny$
begin
 begin update r5_listing_review.proofs set wallet='0:'||repeat('0',64);raise exception 'wallet rewrite allowed';exception when insufficient_privilege then null;end;
 begin delete from r5_listing_review.observations;raise exception 'observation delete allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
rollback;
select 'PASS two restricted NOLOGIN owners: exact claim/consume privileges and actual unrelated DML denial';
