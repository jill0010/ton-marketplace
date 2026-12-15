BEGIN;
-- Service-only projection for a currently authorized claimed automatic event.
-- Manual announcements remain unchanged. No private seller details are returned.
CREATE OR REPLACE FUNCTION public.v4_ops_trade_broadcast_content(p_id uuid,p_lease uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE e v4_ops_private.trade_broadcast_events;p v4_ops_private.trade_broadcast_policy;c record;asset record;expiry bigint;duration integer;
BEGIN
 IF public.v4_ops_customer_bot_authorize(p_id,p_lease) IS DISTINCT FROM true THEN RAISE EXCEPTION 'NOTICE_NOT_AUTHORIZED';END IF;
 SELECT * INTO e FROM v4_ops_private.trade_broadcast_events WHERE outbox_id=p_id;
 IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO STRICT p FROM v4_ops_private.trade_broadcast_policy WHERE singleton;
 IF NOT p.enabled OR p.revision<>e.policy_revision THEN RAISE EXCEPTION 'NOTICE_NOT_AUTHORIZED';END IF;
 SELECT x.* INTO c FROM v4_ops_private.trade_broadcast_candidates(greatest(p.enabled_at,clock_timestamp()-interval '2 hours')) x WHERE x.event_key=e.event_key;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOTICE_NOT_AUTHORIZED';END IF;
 SELECT x.name,x.type INTO STRICT asset FROM public.products x WHERE x.id=c.product_id;
 IF c.kind='listing' AND e.event_key LIKE 'manual-listing:%' THEN
  SELECT v.duration_seconds,CASE WHEN v.duration_seconds>0 THEN floor(extract(epoch FROM v.admitted_at))+v.duration_seconds END INTO duration,expiry FROM public.v4_manual_listing_versions v WHERE v.product_id=c.product_id AND v.version=1;
  IF duration IS NULL OR (expiry IS NOT NULL AND expiry<=extract(epoch FROM clock_timestamp())) THEN RAISE EXCEPTION 'NOTICE_EXPIRED';END IF;
 END IF;
 -- Legacy escrow rows have no verified fixed-price expiry field: omit rather than invent it.
 RETURN jsonb_build_object('kind',c.kind,'name',asset.name,'type',asset.type,'amount',trim_scale(c.amount_nano/1000000000)::text,'url',v4_ops_private.trade_broadcast_product_url(c.product_id,c.kind),'deadline',expiry);
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_trade_broadcast_content(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_trade_broadcast_content(uuid,uuid) TO service_role;
COMMIT;
