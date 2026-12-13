BEGIN;
-- One-time production acceptance housekeeping; not a business review or cancellation.
DO $archive$
DECLARE n integer;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 UPDATE v4_ops_private.tasks SET archived_at=clock_timestamp(),archive_reason='2026-12-13 production employee RBAC acceptance; test record only',revision=revision+1,updated_at=clock_timestamp()
 WHERE archived_at IS NULL AND source_active IS NULL AND ((id='0a183522-abbb-4ba3-8127-37a744a0558b' AND module='finance' AND source_ref='TEST-FINANCE-001' AND state='open' AND revision=1 AND assignee IS NULL) OR (id='a774a338-0d24-4cf4-aa0d-5000cdce4bc2' AND module='premium' AND source_ref='TEST-PREMIUM-001' AND state='reviewed' AND revision=3));
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>2 THEN RAISE EXCEPTION 'Expected exactly two unchanged production acceptance tasks; inspect before archiving';END IF;
END $archive$;
COMMIT;
