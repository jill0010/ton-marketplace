begin;
-- A receipt is not a new proof. It is the existing atomic result of two-provider verification.
-- Check that the invoice, receipt, payment and order are still consistently bound.
create or replace function public.v4_premium_has_verified_receipt(p_order_id uuid)
returns boolean language sql stable security invoker set search_path=public,pg_temp as $proof$
 select exists(
  select 1 from public.v4_premium_stablecoin_invoices i
  join public.v4_premium_stablecoin_receipts r on r.invoice_id=i.id
  join public.premium_orders o on o.id=i.id
  join public.premium_payments p on p.order_id=i.id
  where i.id=p_order_id and r.network=i.network and p.network=i.network
   and p.chain_status='confirmed' and p.tx_hash=i.network||':'||r.event_id
   and p.amount=i.amount_micros::numeric/1000000 and p.receiver_wallet=i.receiver
   and p.jetton_master=i.token_identifier and o.payment_method=i.currency||'_'||i.network
   and o.user_id=i.user_id and o.buyer_wallet=i.buyer_wallet and o.recipient_username=i.recipient_username and o.plan_id=i.plan_id
   and r.evidence->>'eventId'=r.event_id and r.evidence->>'amountMicros'=i.amount_micros::text
 );
$proof$;
revoke all on function public.v4_premium_has_verified_receipt(uuid) from public,anon,authenticated;
grant execute on function public.v4_premium_has_verified_receipt(uuid) to service_role;

-- Executed inside the existing promotion transaction, after payment AND receipt exist.
-- No artificial administrator confirmation. On failure the entire promotion rolls back.
create or replace function public.v4_premium_receipt_to_fulfillment()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $trigger$
begin
 if not public.v4_premium_has_verified_receipt(new.invoice_id) then raise exception 'receipt binding mismatch';end if;
 update public.premium_orders set status='paid',updated_at=now()
 where id=new.invoice_id and status='payment_detected';
 if not found then raise exception 'unexpected receipt order status';end if;
 insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note)
 values(new.invoice_id,null,'stablecoin_payment_verified','payment_detected','paid','Independent chain verification accepted; awaiting manual delivery');
 return new;
end $trigger$;
revoke all on function public.v4_premium_receipt_to_fulfillment() from public,anon,authenticated;
grant execute on function public.v4_premium_receipt_to_fulfillment() to service_role;
drop trigger if exists v4_premium_receipt_to_fulfillment on public.v4_premium_stablecoin_receipts;
create trigger v4_premium_receipt_to_fulfillment after insert on public.v4_premium_stablecoin_receipts
for each row execute function public.v4_premium_receipt_to_fulfillment();

create or replace function public.v4_admin_start_premium_delivery(p_order_id uuid,p_actor_id uuid)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $start$
declare o public.premium_orders%rowtype;
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid then raise exception 'administrator required';end if;
 select * into o from public.premium_orders where id=p_order_id for update;
 if not found or o.status not in ('paid','processing') then raise exception 'order not available for delivery';end if;
 if exists(select 1 from public.v4_premium_refunds r where r.order_id=o.id and r.state in ('requested','approved','manually_recorded')) then raise exception 'refund blocks delivery';end if;
 if o.payment_method in ('USDT_ETH','USDT_TON','USDT_POL','USDT_BSC','USDT_TRX','USDC_ETH','USDC_Base','USDC_POL') or exists(select 1 from public.v4_premium_stablecoin_invoices where id=o.id) then
  if not public.v4_premium_has_verified_receipt(o.id) then raise exception 'verified stablecoin receipt required';end if;
 elsif not exists(select 1 from public.premium_payments p where p.order_id=o.id and p.chain_status='confirmed' and p.admin_confirmed) then raise exception 'confirmed legacy payment required';end if;
 if o.status='paid' then
  update public.premium_orders set status='processing',updated_at=now() where id=o.id;
  insert into public.premium_order_logs(order_id,actor_id,action,old_status,new_status,note) values(o.id,p_actor_id,'manual_premium_delivery_started','paid','processing','Manual delivery started; not yet completed');
 end if;
 return jsonb_build_object('status','processing','already_started',o.status='processing');
end $start$;
revoke all on function public.v4_admin_start_premium_delivery(uuid,uuid) from public,anon,authenticated;
grant execute on function public.v4_admin_start_premium_delivery(uuid,uuid) to service_role;

CREATE OR REPLACE FUNCTION public.admin_complete_premium_delivery(
  p_order_id uuid,
  p_actor_id uuid,
  p_delivery_reference text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS TABLE(order_id uuid, order_no text, status text, already_completed boolean)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_status text;
  v_order_no text;
  v_recipient text;
  v_plan_name text;
  v_delivery_id uuid;
BEGIN
  IF p_actor_id IS DISTINCT FROM '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid THEN
    RAISE EXCEPTION 'Administrator access required';
  END IF;
  IF p_delivery_reference IS NOT NULL AND length(p_delivery_reference) > 512 THEN
    RAISE EXCEPTION 'Delivery reference is too long';
  END IF;
  IF p_note IS NOT NULL AND length(p_note) > 2000 THEN
    RAISE EXCEPTION 'Delivery note is too long';
  END IF;

  SELECT o.status, o.order_no, o.recipient_username, o.plan_name
    INTO v_order_status, v_order_no, v_recipient, v_plan_name
    FROM public.premium_orders o
   WHERE o.id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Premium order not found'; END IF;

  IF v_order_status = 'completed' THEN
    RETURN QUERY SELECT p_order_id, v_order_no, 'completed'::text, true;
    RETURN;
  END IF;
  IF v_order_status NOT IN ('paid', 'processing') THEN
    RAISE EXCEPTION 'Payment must be confirmed before Premium delivery';
  END IF;

  IF EXISTS(SELECT 1 FROM public.v4_premium_stablecoin_invoices i WHERE i.id=p_order_id)
     OR EXISTS(SELECT 1 FROM public.premium_orders o WHERE o.id=p_order_id AND o.payment_method IN ('USDT_ETH','USDT_TON','USDT_POL','USDT_BSC','USDT_TRX','USDC_ETH','USDC_Base','USDC_POL')) THEN
    IF v_order_status <> 'processing' OR NOT public.v4_premium_has_verified_receipt(p_order_id) THEN
      RAISE EXCEPTION 'Start delivery with verified stablecoin receipt first';
    END IF;
  END IF;

  IF EXISTS(SELECT 1 FROM public.v4_premium_refunds r WHERE r.order_id=p_order_id AND r.state IN ('requested','approved','manually_recorded')) THEN
    RAISE EXCEPTION 'Refund blocks delivery';
  END IF;

  SELECT d.id INTO v_delivery_id
    FROM public.premium_delivery_logs d
   WHERE d.order_id = p_order_id
   ORDER BY d.created_at DESC
   LIMIT 1
   FOR UPDATE;

  IF v_delivery_id IS NULL THEN
    INSERT INTO public.premium_delivery_logs (
      order_id, recipient_username, plan_name, delivery_method,
      delivery_reference, operator_id, delivered_at, delivery_status, note
    ) VALUES (
      p_order_id, v_recipient, v_plan_name, 'manual_telegram',
      nullif(btrim(p_delivery_reference), ''), p_actor_id, now(),
      'completed', nullif(btrim(p_note), '')
    );
  ELSE
    UPDATE public.premium_delivery_logs
       SET delivery_reference = COALESCE(nullif(btrim(p_delivery_reference), ''), delivery_reference),
           operator_id = p_actor_id,
           delivered_at = now(),
           delivery_status = 'completed',
           note = COALESCE(nullif(btrim(p_note), ''), note)
     WHERE id = v_delivery_id;
  END IF;

  UPDATE public.premium_orders
     SET status = 'completed', completed_at = now(), updated_at = now()
   WHERE id = p_order_id AND status IN ('paid', 'processing');

  INSERT INTO public.premium_order_logs (
    order_id, actor_id, action, old_status, new_status, note
  ) VALUES (
    p_order_id, p_actor_id, 'manual_premium_delivery_completed',
    v_order_status, 'completed',
    COALESCE(nullif(btrim(p_note), ''), 'Manually activated by administrator.')
  );

  RETURN QUERY SELECT p_order_id, v_order_no, 'completed'::text, false;
END;
$$;


revoke all on function public.admin_complete_premium_delivery(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.admin_complete_premium_delivery(uuid,uuid,text,text) to service_role;

create or replace function public.v4_admin_premium_fulfillment_snapshot(p_actor_id uuid,p_order_ids uuid[])
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $snap$
begin
 if p_actor_id is distinct from '0744f173-3f36-438f-b265-9cb3be95ad78'::uuid or coalesce(cardinality(p_order_ids),0)>200 then raise exception 'administrator required or invalid page';end if;
 return jsonb_build_object(
 'pending',coalesce((select jsonb_agg(to_jsonb(x)) from (select i.id,i.currency,i.network,i.recipient_username,i.plan_id,i.amount_micros::text,i.receiver,i.created_at,i.expires_at from public.v4_premium_stablecoin_invoices i where not exists(select 1 from public.v4_premium_stablecoin_receipts r where r.invoice_id=i.id) order by i.created_at desc limit 200) x),'[]'::jsonb),
 'logs',coalesce((select jsonb_agg(to_jsonb(x)) from (select l.order_id,l.action,l.old_status,l.new_status,l.note,l.created_at from public.premium_order_logs l where l.order_id=any(p_order_ids) order by l.created_at desc limit 600) x),'[]'::jsonb),
 'deliveries',coalesce((select jsonb_agg(to_jsonb(x)) from (select d.order_id,d.delivery_reference,d.note,d.delivered_at from public.premium_delivery_logs d where d.order_id=any(p_order_ids) order by d.created_at desc limit 200) x),'[]'::jsonb)
 );
end $snap$;
revoke all on function public.v4_admin_premium_fulfillment_snapshot(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.v4_admin_premium_fulfillment_snapshot(uuid,uuid[]) to service_role;
-- Existing legacy orders are not rewritten; no test receipt/invoice or payment is inserted.
commit;
