BEGIN;
-- Fixtures only; the transaction rolls back every task, binding and notice.
INSERT INTO v4_ops_private.members(wallet,actor,is_root,display_name,active)
 SELECT wallet,'20000000-0000-0000-0000-000000000002',true,'CI root digest',true FROM v4_ops_private.root_config;
INSERT INTO v4_ops_private.bot_expected_ids(wallet,telegram_id,member_revision)
 SELECT wallet,'10001',revision FROM v4_ops_private.members WHERE is_root;
-- Explicit synthetic owner-only pin; no production identity is provisioned.
INSERT INTO v4_ops_private.bot_root_identity_pin(wallet,telegram_id,member_revision)
 SELECT wallet,'10001',revision FROM v4_ops_private.members WHERE is_root;
INSERT INTO v4_ops_private.bot_bindings(wallet,actor,member_revision,telegram_id)
 SELECT wallet,actor,revision,'10001' FROM v4_ops_private.members WHERE is_root;
UPDATE v4_ops_private.bot_policy SET internal_enabled=true WHERE singleton;
UPDATE v4_ops_private.source_sync SET last_success_at=clock_timestamp() WHERE singleton;
INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority,source_active) VALUES
 ('ads','auto:campaign:30000000-0000-0000-0000-000000000101','CI ads one',2,true),
 ('ads','auto:campaign:30000000-0000-0000-0000-000000000102','CI ads two',2,true),
 ('system','ci-digest-urgent','CI urgent',0,NULL);
DO $test$ BEGIN
 IF has_function_privilege('authenticated','public.v4_ops_bot_claim()','EXECUTE') OR has_function_privilege('anon','public.v4_ops_bot_authorize_send(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'notice privileges widened';END IF;
END $test$;
SET LOCAL ROLE service_role;
SELECT public.v4_ops_bot_health('internal',true);
RESET ROLE;
DELETE FROM v4_ops_private.bot_root_identity_pin;
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_ops_bot_claim() IS NOT NULL THEN RAISE EXCEPTION 'unpinned root notice claimed';END IF;END $test$;
RESET ROLE;
INSERT INTO v4_ops_private.bot_root_identity_pin(wallet,telegram_id,member_revision)
 SELECT wallet,'10001',revision FROM v4_ops_private.members WHERE is_root;
SET LOCAL ROLE service_role;
SELECT set_config('ci.digest_urgent',coalesce(public.v4_ops_bot_claim()::text,'null'),true);
DO $test$ DECLARE n jsonb:=current_setting('ci.digest_urgent')::jsonb;BEGIN
 IF n->>'kind' IS DISTINCT FROM 'urgent' OR n->>'chat_id' IS DISTINCT FROM '10001' THEN RAISE EXCEPTION 'urgent priority lost';END IF;
 IF NOT public.v4_ops_bot_authorize_send((n->>'id')::uuid,(n->>'lease')::uuid) THEN RAISE EXCEPTION 'urgent authorization failed';END IF;
END $test$;
RESET ROLE;
DELETE FROM v4_ops_private.bot_root_identity_pin;
SET LOCAL ROLE service_role;
DO $test$ DECLARE n jsonb:=current_setting('ci.digest_urgent')::jsonb;BEGIN
 IF public.v4_ops_bot_authorize_send((n->>'id')::uuid,(n->>'lease')::uuid) THEN RAISE EXCEPTION 'unpinned root send authorized';END IF;
END $test$;
RESET ROLE;
INSERT INTO v4_ops_private.bot_root_identity_pin(wallet,telegram_id,member_revision)
 SELECT wallet,'10001',revision FROM v4_ops_private.members WHERE is_root;
SET LOCAL ROLE service_role;
DO $test$ DECLARE n jsonb:=current_setting('ci.digest_urgent')::jsonb;BEGIN
 IF NOT public.v4_ops_bot_authorize_send((n->>'id')::uuid,(n->>'lease')::uuid) THEN RAISE EXCEPTION 'exact pin restore failed';END IF;
 IF NOT public.v4_ops_bot_finish((n->>'id')::uuid,(n->>'lease')::uuid,'sent','123') THEN RAISE EXCEPTION 'urgent finish failed';END IF;
END $test$;
RESET ROLE;
UPDATE v4_ops_private.bot_notices SET attempted_at=clock_timestamp()-interval '61 seconds' WHERE kind='urgent';
SET LOCAL ROLE service_role;
SELECT set_config('ci.digest',coalesce(public.v4_ops_bot_claim()::text,'null'),true);
DO $test$ DECLARE n jsonb:=current_setting('ci.digest')::jsonb;BEGIN
 IF n->>'kind' IS DISTINCT FROM 'ordinary' OR n->>'chat_id' IS DISTINCT FROM '10001' THEN RAISE EXCEPTION 'ordinary digest missing';END IF;
 IF NOT public.v4_ops_bot_authorize_send((n->>'id')::uuid,(n->>'lease')::uuid) THEN RAISE EXCEPTION 'ordinary authorization failed';END IF;
 IF public.v4_ops_bot_claim() IS NOT NULL THEN RAISE EXCEPTION 'duplicate batch';END IF;
 IF NOT public.v4_ops_bot_finish((n->>'id')::uuid,(n->>'lease')::uuid,'sent','124') THEN RAISE EXCEPTION 'ordinary finish failed';END IF;
 IF public.v4_ops_bot_finish((n->>'id')::uuid,(n->>'lease')::uuid,'sent','124') THEN RAISE EXCEPTION 'duplicate finish';END IF;
END $test$;
RESET ROLE;
DO $test$ BEGIN
 IF (SELECT count(*) FROM v4_ops_private.bot_notices WHERE kind='ordinary' AND status='sent' AND message_id='124')<>2 THEN RAISE EXCEPTION 'batch not reconciled';END IF;
END $test$;
-- New ordinary tasks are held by the aggregate rate limit.
INSERT INTO v4_ops_private.tasks(module,source_ref,title,priority,source_active) VALUES('ads','auto:campaign:30000000-0000-0000-0000-000000000103','CI ads three',2,true);
UPDATE v4_ops_private.bot_notices SET attempted_at=clock_timestamp()-interval '61 seconds' WHERE kind='ordinary';
SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.v4_ops_bot_claim() IS NOT NULL THEN RAISE EXCEPTION 'ordinary rate limit bypassed';END IF;END $test$;
RESET ROLE;
UPDATE v4_ops_private.bot_notices SET attempted_at=clock_timestamp()-interval '6 minutes' WHERE attempted_at IS NOT NULL;
SET LOCAL ROLE service_role;
SELECT set_config('ci.digest_revoke',coalesce(public.v4_ops_bot_claim()::text,'null'),true);
RESET ROLE;
UPDATE v4_ops_private.members SET active=false WHERE is_root;
SET LOCAL ROLE service_role;
DO $test$ DECLARE n jsonb:=current_setting('ci.digest_revoke')::jsonb;BEGIN
 IF n->>'kind' IS DISTINCT FROM 'ordinary' THEN RAISE EXCEPTION 'new ordinary digest missing';END IF;
 IF public.v4_ops_bot_authorize_send((n->>'id')::uuid,(n->>'lease')::uuid) THEN RAISE EXCEPTION 'revoked root still authorized';END IF;
 IF NOT public.v4_ops_bot_finish((n->>'id')::uuid,(n->>'lease')::uuid,'failed',NULL) THEN RAISE EXCEPTION 'definite unsent batch not reconciled';END IF;
END $test$;
RESET ROLE;
ROLLBACK;
