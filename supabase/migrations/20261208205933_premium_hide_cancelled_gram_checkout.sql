alter table public.premium_orders add column if not exists customer_cancelled_at timestamptz;

CREATE OR REPLACE FUNCTION public.v4_admin_premium_order_page(p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare ids uuid[]; orders_json jsonb; pending_json jsonb;
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required';end if;
 -- Archived records automatically reappear if payment/evidence or a non-abandoned state arrives later.
 select coalesce(array_agg(x.id),'{}'::uuid[]),coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb) into ids,orders_json
 from (select o.id,o.order_no,o.buyer_wallet,o.recipient_username,o.plan_name,o.gram_amount,o.gram_usd_rate,o.usd_amount,o.payment_method,o.payment_address,o.status,o.created_at,o.expires_at,o.paid_at,o.completed_at,public.v4_premium_can_archive_legacy(o.id) as can_archive
 from public.premium_orders o where (o.admin_archived_at is null or not public.v4_premium_can_archive_legacy(o.id)) and not public.v4_premium_hide_abandoned_gram(o.id)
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
end $function$;

CREATE OR REPLACE FUNCTION public.v4_cancel_unpaid_gram_checkout(p_order_id uuid, p_user_id uuid, p_wallet text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare o public.premium_orders%rowtype;
begin
 select * into o from public.premium_orders x where x.id=p_order_id and x.user_id=p_user_id and x.buyer_wallet=p_wallet for update;
 if not found or o.payment_method<>'GRAM' or o.status<>'pending' or o.paid_at is not null or o.completed_at is not null
 or exists(select 1 from public.premium_payments p where p.order_id=o.id)
 or exists(select 1 from public.premium_delivery_logs d where d.order_id=o.id)
 or exists(select 1 from public.v4_premium_refunds r where r.order_id=o.id)
 or exists(select 1 from public.v4_premium_paid_notification_leases n where n.order_id=o.id) then return false; end if;
 update public.premium_orders set customer_cancelled_at=coalesce(customer_cancelled_at,now()) where id=o.id;
 return true;
end $function$;

CREATE OR REPLACE FUNCTION public.v4_premium_hide_abandoned_gram(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select exists(select 1 from public.premium_orders o where o.id=p_id and o.payment_method='GRAM' and o.status='pending'
 and (o.customer_cancelled_at is not null or o.expires_at<=now())
 and o.paid_at is null and o.completed_at is null
 and not exists(select 1 from public.premium_payments p where p.order_id=o.id)
 and not exists(select 1 from public.premium_delivery_logs d where d.order_id=o.id)
 and not exists(select 1 from public.v4_premium_refunds r where r.order_id=o.id)
 and not exists(select 1 from public.v4_premium_paid_notification_leases n where n.order_id=o.id));
$function$;
revoke all on function public.v4_premium_hide_abandoned_gram(uuid),public.v4_cancel_unpaid_gram_checkout(uuid,uuid,text),public.v4_admin_premium_order_page(uuid) from public,anon,authenticated;
grant execute on function public.v4_premium_hide_abandoned_gram(uuid),public.v4_cancel_unpaid_gram_checkout(uuid,uuid,text),public.v4_admin_premium_order_page(uuid) to service_role;
