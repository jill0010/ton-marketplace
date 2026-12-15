BEGIN;
SET LOCAL ROLE service_role;
SELECT set_config('ci.support_ticket',public.v4_ops_support_bot('999880','trade')::text,true);
DO $test$ DECLARE v jsonb:=current_setting('ci.support_ticket')::jsonb;BEGIN
 IF v->>'state' IS DISTINCT FROM 'open' OR v->>'id' IS NULL THEN RAISE EXCEPTION 'ticket missing';END IF;
 IF public.v4_ops_support_bot('999880','ads')->>'id' IS DISTINCT FROM v->>'id' THEN RAISE EXCEPTION 'duplicate open ticket';END IF;
 IF public.v4_ops_support_bot('999881',NULL) IS NOT NULL THEN RAISE EXCEPTION 'cross-customer ticket leak';END IF;
 IF public.v4_ops_trade_broadcast_tick() THEN RAISE EXCEPTION 'disabled broadcast queued';END IF;
 IF has_function_privilege('authenticated','public.v4_ops_support_bot(text,text)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_support_resolve(uuid,bigint,text)','EXECUTE') THEN RAISE EXCEPTION 'unsafe grants';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN IF NOT EXISTS(SELECT 1 FROM v4_ops_private.tasks WHERE module='support' AND source_ref='bot-support:'||(current_setting('ci.support_ticket')::jsonb->>'id')) THEN RAISE EXCEPTION 'support missing from shared queue';END IF;END $test$;
ROLLBACK;
