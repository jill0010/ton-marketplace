begin;
-- Soft deletion only: retain invoices/unique amounts/financial history for late-transfer recovery.
alter table public.premium_orders add column if not exists admin_archived_at timestamptz;
alter table public.premium_orders add column if not exists admin_archived_by uuid;
alter table public.v4_premium_stablecoin_invoices add column if not exists admin_archived_at timestamptz;
alter table public.v4_premium_stablecoin_invoices add column if not exists admin_archived_by uuid;
create or replace function public.v4_premium_can_archive_legacy(p_id uuid)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $f$
 select exists(select 1 from public.premium_orders o where o.id=p_id
 and o.status in ('pending','expired','cancelled') and o.expires_at<=now()
 and o.paid_at is null and o.completed_at is null
 and not exists(select 1 from public.premium_payments p where p.order_id=o.id)
 and not exists(select 1 from public.premium_delivery_logs d where d.order_id=o.id)
 and not exists(select 1 from public.v4_premium_refunds r where r.order_id=o.id)
 and not exists(select 1 from public.v4_premium_paid_notification_leases n where n.order_id=o.id)
 and not exists(select 1 from public.v4_premium_stablecoin_invoices i where i.id=o.id));
$f$;
create or replace function public.v4_premium_can_archive_invoice(p_id uuid)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $f$
 select exists(select 1 from public.v4_premium_stablecoin_invoices i where i.id=p_id
 and i.expires_at<=now() and not exists(select 1 from public.v4_premium_stablecoin_receipts r where r.invoice_id=i.id)
 and not exists(select 1 from public.premium_orders o where o.id=i.id)
 and not exists(select 1 from public.v4_premium_payment_exceptions e where e.invoice_id=i.id)
 and not exists(select 1 from public.v4_premium_unmatched_claims c where c.invoice_id=i.id));
$f$;
create or replace function public.v4_admin_archive_premium_order(p_actor_id uuid,p_order_id uuid,p_kind text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $f$
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required';end if;
 if p_kind='order' then
  perform 1 from public.premium_orders where id=p_order_id for update;
  if not found or not public.v4_premium_can_archive_legacy(p_order_id) then raise exception 'only expired unpaid orders without financial records may be deleted';end if;
  update public.premium_orders set admin_archived_at=coalesce(admin_archived_at,now()),admin_archived_by=coalesce(admin_archived_by,p_actor_id) where id=p_order_id;
 elsif p_kind='invoice' then
  perform 1 from public.v4_premium_stablecoin_invoices where id=p_order_id for update;
  if not found or not public.v4_premium_can_archive_invoice(p_order_id) then raise exception 'only expired unpaid invoices without evidence or claims may be deleted';end if;
  update public.v4_premium_stablecoin_invoices set admin_archived_at=coalesce(admin_archived_at,now()),admin_archived_by=coalesce(admin_archived_by,p_actor_id) where id=p_order_id;
 else raise exception 'invalid record kind';end if;
 return jsonb_build_object('status','archived');
end $f$;
create or replace function public.v4_admin_premium_order_page(p_actor_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $f$
declare ids uuid[]; orders_json jsonb; pending_json jsonb;
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required';end if;
 -- Archived records automatically reappear if payment/evidence or a non-abandoned state arrives later.
 select coalesce(array_agg(x.id),'{}'::uuid[]),coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into ids,orders_json
 from (select o.id,o.order_no,o.buyer_wallet,o.recipient_username,o.plan_name,o.gram_amount,o.gram_usd_rate,o.usd_amount,o.payment_method,o.payment_address,o.status,o.created_at,o.expires_at,o.paid_at,o.completed_at,public.v4_premium_can_archive_legacy(o.id) as can_archive
 from public.premium_orders o where o.admin_archived_at is null or not public.v4_premium_can_archive_legacy(o.id)
 order by o.created_at desc limit 200) x;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into pending_json
 from (select i.id,i.currency,i.network,i.recipient_username,i.plan_id,i.amount_micros::text,i.receiver,i.created_at,i.expires_at,public.v4_premium_can_archive_invoice(i.id) as can_archive
 from public.v4_premium_stablecoin_invoices i where not exists(select 1 from public.v4_premium_stablecoin_receipts r where r.invoice_id=i.id)
 and (i.admin_archived_at is null or not public.v4_premium_can_archive_invoice(i.id))
 order by i.created_at desc limit 200) x;
 return jsonb_build_object('orders',orders_json,'pending',pending_json,
 'payments',coalesce((select jsonb_agg(to_jsonb(x)) from (select p.id,p.order_id,p.network,p.tx_hash,p.sender_wallet,p.receiver_wallet,p.amount,p.chain_status,p.admin_confirmed,p.admin_confirmed_at,p.chain_timestamp,p.telegram_notified_at from public.premium_payments p where p.order_id=any(ids)) x),'[]'::jsonb),
 'logs',coalesce((select jsonb_agg(to_jsonb(x)) from (select l.order_id,l.action,l.old_status,l.new_status,l.note,l.created_at from public.premium_order_logs l where l.order_id=any(ids) order by l.created_at desc limit 600) x),'[]'::jsonb),
 'deliveries',coalesce((select jsonb_agg(to_jsonb(x)) from (select d.order_id,d.delivery_reference,d.note,d.delivered_at from public.premium_delivery_logs d where d.order_id=any(ids) order by d.created_at desc limit 200) x),'[]'::jsonb));
end $f$;
revoke all on function public.v4_premium_can_archive_legacy(uuid),public.v4_premium_can_archive_invoice(uuid),public.v4_admin_archive_premium_order(uuid,uuid,text),public.v4_admin_premium_order_page(uuid) from public,anon,authenticated;
grant execute on function public.v4_premium_can_archive_legacy(uuid),public.v4_premium_can_archive_invoice(uuid),public.v4_admin_archive_premium_order(uuid,uuid,text),public.v4_admin_premium_order_page(uuid) to service_role;
commit;
