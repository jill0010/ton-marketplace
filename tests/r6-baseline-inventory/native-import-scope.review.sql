-- REVIEW ONLY: disposable assembled lab. No production migrations or gate changes.
begin;
set local search_path=pg_catalog;
do $guard$ declare f text;h text;begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 for f,h in select * from (values
 ('public.v4_offchain_native_import_allowed(text)','fe56e115b36a84902d1a3cfaac34dccb'),
 ('public.v4_offchain_native_import(text,text,text,text,text)','59aa6b9bfcbe3b96e620ea3915f43f7c')
 ) v(f,h) loop
 if to_regprocedure(f) is null or md5(pg_get_functiondef(to_regprocedure(f))) is distinct from h then raise exception 'D native import installed source drift %',f;end if;
 end loop;
end $guard$;
-- Discovery only: exact numeric ID and actor, no profile or wallet data.
-- The selected revision is subsequently locked and revalidated.
create function v4_channel_admin_private.r6_native_import_identity(p_actor uuid,p_id text)
returns table(session_id uuid,verified_at timestamptz)
language sql volatile security definer set search_path='' as $fn$
 select t.session_id,t.verified_at from public.v4_telegram_identities t
 where t.actor=p_actor and t.telegram_id=p_id and t.expires_at>clock_timestamp()
 and v4_channel_admin_private.eligibility_session_exists(t.actor,t.session_id,t.telegram_id,t.verified_at)
 and exists(select 1 from v4_channel_admin_private.r5_session_guard g where g.actor=t.actor and g.session_id=t.session_id and g.telegram_id=t.telegram_id and g.revision=t.verified_at and g.closed_at is null)
 order by t.verified_at desc,t.session_id limit 1
$fn$;
alter function v4_channel_admin_private.r6_native_import_identity(uuid,text) owner to r5_native_owner;
revoke all on function v4_channel_admin_private.r6_native_import_identity(uuid,text) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.r6_native_import_identity(uuid,text) to service_role;

-- Trusted bot entry has numeric ID rather than a browser bearer token.
-- Resolve only from the durable linked wallet and a currently live native
-- session; never interpret a chat or caller-supplied username as ownership.
create function v4_channel_admin_private.r6_native_import_scope(p_id text)
returns table(actor uuid,session_id uuid,verified_at timestamptz,wallet_identity_id uuid)
language plpgsql volatile security invoker set search_path='' as $fn$
declare picked record; again record;
begin
 if p_id is null or p_id !~ '^[1-9][0-9]{0,19}$' or not public.v4_offchain_native_import_enabled() then return;end if;
 select s.auth_user_id as a,t.session_id as sid,t.verified_at as rev,w.id as wid into picked
 from private.v4_offchain_wallet_accounts l
 join private.wallet_identities w on w.id=l.wallet_identity_id and w.network='-239'
 join private.wallet_identity_sessions s on s.wallet_identity_id=w.id and s.proof_expires_at>clock_timestamp()
 cross join lateral v4_channel_admin_private.r6_native_import_identity(s.auth_user_id,p_id) t
 where l.telegram_id=p_id
 order by t.verified_at desc,t.session_id,s.auth_user_id limit 1;
 if not found then return;end if;
 if not v4_channel_admin_private.r5_business_identity_live(picked.a,picked.sid,p_id,picked.rev) then return;end if;
 if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41970)) then return;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41962));
 -- Native -> seller -> wallet -> linked account. Do not switch authority
 -- after waiting, even if a different valid session has appeared.
 perform 1 from private.wallet_identity_sessions s join private.wallet_identities w on w.id=s.wallet_identity_id
 where s.auth_user_id=picked.a and s.wallet_identity_id=picked.wid and w.network='-239' and s.proof_expires_at>clock_timestamp() for update of s;
 if not found then return;end if;
 perform 1 from private.v4_offchain_wallet_accounts l where l.telegram_id=p_id and l.wallet_identity_id=picked.wid for share;
 if not found then return;end if;
 select * into again from v4_channel_admin_private.r6_native_import_identity(picked.a,p_id);
 if not found or again.session_id is distinct from picked.sid or again.verified_at is distinct from picked.rev
 or not public.v4_offchain_native_import_enabled() or not v4_channel_admin_private.r5_business_identity_live(picked.a,picked.sid,p_id,picked.rev) then return;end if;
 return query select picked.a,picked.sid,picked.rev,picked.wid;
end $fn$;
revoke all on function v4_channel_admin_private.r6_native_import_scope(text) from public,anon,authenticated,service_role,v4_offchain_candidate_operator;
grant execute on function v4_channel_admin_private.r6_native_import_scope(text) to service_role;
create or replace function public.v4_offchain_native_import_allowed(p_id text)
returns boolean language sql volatile security invoker set search_path='' as $fn$
 select exists(select 1 from v4_channel_admin_private.r6_native_import_scope(p_id))
$fn$;
create or replace function public.v4_offchain_native_import(p_id text,p_chat text,p_type text,p_username text,p_title text)
returns text language plpgsql security invoker set search_path='' as $fn$
declare bound record;
begin
 if p_chat is null or p_chat !~ '^-[1-9][0-9]{0,19}$' or p_username is null or p_username !~ '^[a-z0-9_]{1,32}$' or p_type is null or p_type not in ('channel','supergroup') or p_title is null or length(p_title)>255 then raise exception 'Invalid native asset';end if;
 select * into bound from v4_channel_admin_private.r6_native_import_scope(p_id);
 if not found then return 'not_linked';end if;
 if exists(select 1 from public.v4_offchain_channels where chat_id=p_chat) then
  if exists(select 1 from public.v4_offchain_channels where chat_id=p_chat and seller_telegram_id=p_id and chat_type=p_type) then return 'already_saved';end if;
  return 'conflict';
 end if;
 if (select count(*) from public.v4_offchain_channels where seller_telegram_id=p_id)>=200 then return 'limit';end if;
 if not public.v4_offchain_native_import_enabled()
 or not v4_channel_admin_private.r5_business_identity_live(bound.actor,bound.session_id,p_id,bound.verified_at)
 or not exists(select 1 from private.wallet_identity_sessions s join private.v4_offchain_wallet_accounts l on l.wallet_identity_id=s.wallet_identity_id where s.auth_user_id=bound.actor and s.wallet_identity_id=bound.wallet_identity_id and l.telegram_id=p_id and s.proof_expires_at>clock_timestamp()) then return 'not_linked';end if;
 insert into public.v4_offchain_channels(chat_id,seller_telegram_id,username,title,chat_type,state) values(p_chat,p_id,p_username,p_title,p_type,'draft') on conflict(chat_id) do nothing;
 if found then return 'imported';end if;
 return 'conflict';
end $fn$;
do $acl$ declare f text;r text;begin
 foreach f in array array['public.v4_offchain_native_import_allowed(text)','public.v4_offchain_native_import(text,text,text,text,text)','v4_channel_admin_private.r6_native_import_identity(uuid,text)','v4_channel_admin_private.r6_native_import_scope(text)'] loop
  foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
   if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'D native import ACL drift % %',f,r;end if;
  end loop;
  if not exists(select 1 from pg_proc p join pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure(f) and p.proconfig @> array['search_path=""'] and ((p.proname='r6_native_import_identity' and p.prosecdef and o.rolname='r5_native_owner' and not(o.rolcanlogin or o.rolsuper or o.rolbypassrls)) or (p.proname<>'r6_native_import_identity' and not p.prosecdef and o.rolname='r5_lab'))) then raise exception 'D native import owner drift %',f;end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or x.is_grantable)) then raise exception 'D native import unsafe ACL %',f;end if;
 end loop;
 if has_table_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,DELETE') or has_any_column_privilege('service_role','public.v4_telegram_identities','SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'D native import identity table reopened';end if;
 if public.v4_offchain_native_import_enabled() then raise exception 'D native import default gate open';end if;
end $acl$;
commit;
