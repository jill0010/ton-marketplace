CREATE OR REPLACE FUNCTION public.admin_complete_premium_delivery(p_order_id uuid, p_actor_id uuid, p_delivery_reference text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS TABLE(order_id uuid, order_no text, status text, already_completed boolean)
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    IF NOT public.v4_premium_has_verified_receipt(p_order_id) THEN
      RAISE EXCEPTION 'Verified stablecoin receipt required';
    END IF;
    -- Preserve the existing receipt/refund/locking checks. The intermediate
    -- transition is performed inside this transaction, not by a UI button.
    IF v_order_status = 'paid' THEN
      PERFORM public.v4_admin_start_premium_delivery(p_order_id, p_actor_id);
      v_order_status := 'processing';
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
   WHERE premium_orders.id = p_order_id AND premium_orders.status IN ('paid', 'processing');

  INSERT INTO public.premium_order_logs (
    order_id, actor_id, action, old_status, new_status, note
  ) VALUES (
    p_order_id, p_actor_id, 'manual_premium_delivery_completed',
    v_order_status, 'completed',
    COALESCE(nullif(btrim(p_note), ''), 'Manually activated by administrator.')
  );

  RETURN QUERY SELECT p_order_id, v_order_no, 'completed'::text, false;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_complete_premium_delivery(uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_complete_premium_delivery(uuid,uuid,text,text) TO service_role;
