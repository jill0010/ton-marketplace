-- Review-only: exact final role-boundary version of the existing pilot wrapper.
begin;
set local search_path=pg_catalog;
do $guard$ begin
 if current_database()<>'r5_channel_workspace_lab' or current_user<>'r5_lab' then raise exception 'not disposable integrated lab';end if;
 if md5(pg_get_functiondef('public.v4_offchain_request_pilot_cancel(uuid,uuid,text,timestamptz,uuid)'::regprocedure)) is distinct from '2086e60c3d3261c65d2eaea087ebbb1c' then raise exception 'R6 B pilot wrapper source drift';end if;
end $guard$;
create or replace function public.v4_offchain_request_pilot_cancel(p_actor uuid,p_session uuid,p_id text,p_verified_at timestamptz,p_order uuid)
returns boolean language plpgsql volatile security invoker set search_path='' as $fn$
begin
 if not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 -- Same order as direct voluntary cancellation and the existing timeout path.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id,41964));
 perform 1 from public.v4_offchain_orders o where o.id=p_order and o.buyer_telegram_id=p_id and o.state='pilot_locked' for update;
 if not found then return false;end if;
 perform 1 from public.v4_offchain_delivery d where d.order_id=p_order and d.network_global_id=-3 for update;
 if not found then return false;end if;
 -- Recheck the enrolled identity after the wait, not before locking.
 -- The owner-admitted delivery ledger is the only funded evidence this
 -- service RPC reads; do not reopen the private payment intent table.
 perform 1 from public.v4_offchain_delivery d join public.v4_offchain_orders o on o.id=d.order_id and o.chat_id=d.chat_id
 join public.v4_offchain_testnet_pilot p on p.order_id=o.id and p.chat_id=d.chat_id
 where d.order_id=p_order and d.network_global_id=-3 and p.network_global_id=-3
 and o.state='pilot_locked' and o.buyer_telegram_id=p_id and p.buyer_id=p_id
 and o.seller_telegram_id=p.seller_id and o.recipient_telegram_id=p.recipient_id
 and d.recipient_seen_at is null and d.state in ('awaiting_delivery','cancel_review')
 for share of p;
 if not found or not v4_channel_admin_private.r5_business_identity_live(p_actor,p_session,p_id,p_verified_at) then return false;end if;
 return public.v4_offchain_request_delivery_cancel(p_actor,p_session,p_id,p_verified_at,p_order);
end $fn$;
do $acl$ declare r text; f text:='public.v4_offchain_request_pilot_cancel(uuid,uuid,text,timestamptz,uuid)';begin
 foreach r in array array['anon','authenticated','service_role','v4_offchain_candidate_operator'] loop
  if has_function_privilege(r,f,'EXECUTE') is distinct from (r='service_role') then raise exception 'pilot wrapper ACL drift %',r;end if;
 end loop;
 if not exists(select 1 from pg_proc p where p.oid=to_regprocedure(f) and not p.prosecdef and p.proconfig @> array['search_path=""'] and p.proowner=(select oid from pg_roles where rolname='r5_lab')) then raise exception 'pilot wrapper owner/mode drift';end if;
 if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x where p.oid=to_regprocedure(f) and x.privilege_type='EXECUTE' and (x.grantee not in (p.proowner,(select oid from pg_roles where rolname='service_role')) or x.is_grantable)) then raise exception 'pilot wrapper grant drift';end if;
 if has_table_privilege('service_role','public.v4_offchain_testnet_payment_intents','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') or has_any_column_privilege('service_role','public.v4_offchain_testnet_payment_intents','SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'private payment ledger privilege reopened';end if;
end $acl$;
commit;
