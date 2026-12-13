BEGIN;
DO $archive$ DECLARE n integer;BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.bot_notices WHERE task_id='d2da3cf2-525e-4dc4-8026-865e4d146a54' AND kind='urgent' AND status='sent' AND message_id IS NOT NULL) THEN RAISE EXCEPTION 'Missing production send evidence';END IF;
 UPDATE v4_ops_private.tasks SET archived_at=clock_timestamp(),archive_reason='2026-12-13 internal Bot production notification acceptance; test only',revision=revision+1,updated_at=clock_timestamp()
 WHERE archived_at IS NULL AND source_active IS NULL AND module='system' AND state='open' AND revision=1 AND assignee IS NULL AND ((id='c5bda80a-6eb4-459e-8b36-93a45de559ee' AND source_ref='TEST-BOT-001' AND priority=1) OR (id='d2da3cf2-525e-4dc4-8026-865e4d146a54' AND source_ref='TEST-BOT-002' AND priority=0));
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>2 THEN RAISE EXCEPTION 'Expected two unchanged test tasks';END IF;
END $archive$;
COMMIT;
