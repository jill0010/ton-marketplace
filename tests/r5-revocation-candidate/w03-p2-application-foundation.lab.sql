-- SYNTHETIC disposable PostgreSQL lab ONLY; never pass to a remote SQL console.
-- Runner creates a new private initdb cluster and invokes postgres --single.
BEGIN;
DO $guard$
BEGIN
 IF current_setting('w03.p2_lab', true) IS DISTINCT FROM 'disposable-single-user-fixture'
    OR inet_server_addr() IS NOT NULL OR current_user <> 'w03_p2_bootstrap'
    OR to_regnamespace('w03_p2_control') IS NOT NULL
    OR to_regnamespace('w03_p2_reference') IS NOT NULL
    OR to_regnamespace('w03_p2_target') IS NOT NULL
    OR to_regnamespace('w03_p2_empty') IS NOT NULL THEN
   RAISE EXCEPTION 'W03_P2_LAB_GUARD';
 END IF;
END $guard$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA w03_p2_control;
CREATE SCHEMA w03_p2_reference;
CREATE SCHEMA w03_p2_target;
CREATE SCHEMA w03_p2_empty;
REVOKE ALL ON SCHEMA w03_p2_control, w03_p2_reference, w03_p2_target, w03_p2_empty FROM PUBLIC, anon, authenticated, service_role;
-- Fixture's expected catalog is constructed independently of the installer.
CREATE TABLE w03_p2_reference.fixture_a(id integer PRIMARY KEY, note text NOT NULL, CHECK (length(note) > 0));
CREATE TABLE w03_p2_reference.fixture_b(id integer PRIMARY KEY, note text NOT NULL, CHECK (length(note) > 0));
ALTER TABLE w03_p2_reference.fixture_a ENABLE ROW LEVEL SECURITY;
ALTER TABLE w03_p2_reference.fixture_b ENABLE ROW LEVEL SECURITY;
ALTER TABLE w03_p2_reference.fixture_a FORCE ROW LEVEL SECURITY;
ALTER TABLE w03_p2_reference.fixture_b FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA w03_p2_reference FROM PUBLIC, anon, authenticated, service_role;
-- Pre-existing state includes an unrelated marker and an independent migration ledger.
CREATE TABLE w03_p2_target.fixture_a(id integer PRIMARY KEY, note text NOT NULL, CHECK (length(note) > 0));
ALTER TABLE w03_p2_target.fixture_a ENABLE ROW LEVEL SECURITY;
ALTER TABLE w03_p2_target.fixture_a FORCE ROW LEVEL SECURITY;
REVOKE ALL ON w03_p2_target.fixture_a FROM PUBLIC, anon, authenticated, service_role;
INSERT INTO w03_p2_target.fixture_a VALUES (7,'existing synthetic row');
CREATE TABLE w03_p2_control.marker(id integer PRIMARY KEY, note text NOT NULL);
INSERT INTO w03_p2_control.marker VALUES (1,'unrelated synthetic row');
CREATE TABLE w03_p2_control.ledger(version text PRIMARY KEY);
INSERT INTO w03_p2_control.ledger VALUES ('synthetic-ledger-untouched');

CREATE FUNCTION w03_p2_control.catalog(s name, t name) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
 SELECT jsonb_build_object(
 'kind',c.relkind,'persistence',c.relpersistence,'owner',c.relowner,'acl',c.relacl,
 'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'options',c.reloptions,
 'columns',(SELECT jsonb_agg(jsonb_build_array(a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attidentity,a.attgenerated,a.attacl,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)
            FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
            WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_array(conname,contype,convalidated,condeferrable,condeferred,replace(pg_get_constraintdef(oid),s||'.','fixture_schema.')) ORDER BY conname) FROM pg_constraint WHERE conrelid=c.oid),
 'indexes',(SELECT jsonb_agg(jsonb_build_array(ic.relname,i.indisvalid,i.indisready,replace(pg_get_indexdef(i.indexrelid),s||'.','fixture_schema.')) ORDER BY ic.relname) FROM pg_index i JOIN pg_class ic ON ic.oid=i.indexrelid WHERE i.indrelid=c.oid),
 'policies',(SELECT jsonb_agg(jsonb_build_array(polname,polcmd,polpermissive,polroles,pg_get_expr(polqual,polrelid),pg_get_expr(polwithcheck,polrelid)) ORDER BY polname) FROM pg_policy WHERE polrelid=c.oid),
 'triggers',(SELECT jsonb_agg(jsonb_build_array(tgname,tgenabled,replace(pg_get_triggerdef(oid),s||'.','fixture_schema.')) ORDER BY tgname) FROM pg_trigger WHERE tgrelid=c.oid),
 'effective',(SELECT jsonb_agg(jsonb_build_array(r,p,has_table_privilege(r,c.oid,p)) ORDER BY r,p) FROM unnest(ARRAY['anon','authenticated','service_role']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p))
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=s AND c.relname=t;
$fn$;

CREATE FUNCTION w03_p2_control.install(s name, inject_failure boolean DEFAULT false) RETURNS integer
LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
DECLARE t name; expected jsonb; observed jsonb; changed integer:=0;
BEGIN
 IF s NOT IN ('w03_p2_target','w03_p2_empty') OR current_setting('w03.p2_lab',true) IS DISTINCT FROM 'disposable-single-user-fixture' THEN RAISE EXCEPTION 'W03_P2_LAB_GUARD'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_schema_privilege(r,s,'USAGE') OR has_schema_privilege(r,s,'CREATE')) THEN RAISE EXCEPTION 'W03_P2_SCHEMA_DRIFT'; END IF;
 -- Lock is local serialization only. Prevalidate all existing objects before creating any.
 PERFORM pg_advisory_xact_lock(3020202);
 FOREACH t IN ARRAY ARRAY['fixture_a','fixture_b']::name[] LOOP
   expected:=w03_p2_control.catalog('w03_p2_reference',t);
   observed:=w03_p2_control.catalog(s,t);
   IF expected IS NULL OR (observed IS NOT NULL AND observed IS DISTINCT FROM expected) THEN
     RAISE EXCEPTION 'W03_P2_CONFLICT';
   END IF;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['fixture_a','fixture_b']::name[] LOOP
   IF w03_p2_control.catalog(s,t) IS NULL THEN
     EXECUTE format('CREATE TABLE %I.%I(id integer PRIMARY KEY, note text NOT NULL, CHECK(length(note)>0))',s,t);
     EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY',s,t);
     EXECUTE format('ALTER TABLE %I.%I FORCE ROW LEVEL SECURITY',s,t);
     EXECUTE format('REVOKE ALL ON %I.%I FROM PUBLIC, anon, authenticated, service_role',s,t);
     changed:=changed+1;
     IF inject_failure THEN RAISE EXCEPTION 'W03_P2_INJECTED'; END IF;
   END IF;
   IF w03_p2_control.catalog(s,t) IS DISTINCT FROM w03_p2_control.catalog('w03_p2_reference',t) THEN
     RAISE EXCEPTION 'W03_P2_POSTCHECK';
   END IF;
 END LOOP;
 RETURN changed;
END $fn$;

DO $cases$
DECLARE prior_oid oid:= 'w03_p2_target.fixture_a'::regclass;
        prior_catalog jsonb:=w03_p2_control.catalog('w03_p2_target','fixture_a');
        marker jsonb:=(SELECT jsonb_agg(to_jsonb(x)) FROM w03_p2_control.marker x);
        ledger jsonb:=(SELECT jsonb_agg(to_jsonb(x)) FROM w03_p2_control.ledger x);
        data_before jsonb:=(SELECT jsonb_agg(to_jsonb(x)) FROM w03_p2_target.fixture_a x);
        r name; verb text; denied integer:=0;
BEGIN
 -- Mixed-state injected failure: newly created table must disappear.
 BEGIN
   PERFORM w03_p2_control.install('w03_p2_target',true);
   RAISE EXCEPTION 'expected inject failure';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'W03_P2_INJECTED' THEN RAISE; END IF;
 END;
 IF to_regclass('w03_p2_target.fixture_b') IS NOT NULL THEN RAISE EXCEPTION 'rollback failed'; END IF;
 RAISE WARNING 'W03_P2_ATOMIC_PASS';
 -- Drift in existing object's columns, direct ACL, or policy must block before any create.
 BEGIN
   ALTER TABLE w03_p2_target.fixture_a ADD COLUMN drift int;
   PERFORM w03_p2_control.install('w03_p2_target');
   RAISE EXCEPTION 'expected column conflict';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'W03_P2_CONFLICT' THEN RAISE; END IF;
 END;
 BEGIN
   GRANT SELECT ON w03_p2_target.fixture_a TO anon;
   PERFORM w03_p2_control.install('w03_p2_target');
   RAISE EXCEPTION 'expected ACL conflict';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'W03_P2_CONFLICT' THEN RAISE; END IF;
 END;
 BEGIN
   CREATE POLICY drift ON w03_p2_target.fixture_a TO authenticated USING (true);
   PERFORM w03_p2_control.install('w03_p2_target');
   RAISE EXCEPTION 'expected policy conflict';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'W03_P2_CONFLICT' THEN RAISE; END IF;
 END;
 IF to_regclass('w03_p2_target.fixture_b') IS NOT NULL THEN RAISE EXCEPTION 'conflict created new table'; END IF;
 RAISE WARNING 'W03_P2_CONFLICT_3_PASS';
 IF w03_p2_control.install('w03_p2_target')<>1 OR w03_p2_control.install('w03_p2_target')<>0 THEN RAISE EXCEPTION 'mixed/noop failed'; END IF;
 IF 'w03_p2_target.fixture_a'::regclass::oid<>prior_oid OR w03_p2_control.catalog('w03_p2_target','fixture_a') IS DISTINCT FROM prior_catalog THEN RAISE EXCEPTION 'existing identity or catalog changed'; END IF;
 IF (SELECT jsonb_agg(to_jsonb(x)) FROM w03_p2_target.fixture_a x) IS DISTINCT FROM data_before OR (SELECT count(*) FROM w03_p2_target.fixture_b)<>0 THEN RAISE EXCEPTION 'data changed'; END IF;
 RAISE WARNING 'W03_P2_MIXED_IDEMPOTENT_PASS';
 IF w03_p2_control.install('w03_p2_empty')<>2 OR w03_p2_control.install('w03_p2_empty')<>0 THEN RAISE EXCEPTION 'missing/noop failed'; END IF;
 RAISE WARNING 'W03_P2_EMPTY_IDEMPOTENT_PASS';
 -- Actual role execution, including a synthetic service role with BYPASSRLS.
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
   FOREACH verb IN ARRAY ARRAY['SELECT * FROM w03_p2_target.fixture_b','INSERT INTO w03_p2_target.fixture_b VALUES (1,''x'')','UPDATE w03_p2_target.fixture_b SET note=''x''','DELETE FROM w03_p2_target.fixture_b'] LOOP
     BEGIN
       EXECUTE format('SET LOCAL ROLE %I',r);
       EXECUTE verb;
       RESET ROLE;
       RAISE EXCEPTION 'unexpected access';
     EXCEPTION WHEN insufficient_privilege THEN
       RESET ROLE;
       denied:=denied+1;
     END;
   END LOOP;
 END LOOP;
 IF denied<>12 THEN RAISE EXCEPTION 'role denial count'; END IF;
 RAISE WARNING 'W03_P2_ROLE_12_PASS';
 IF (SELECT jsonb_agg(to_jsonb(x)) FROM w03_p2_control.marker x) IS DISTINCT FROM marker OR (SELECT jsonb_agg(to_jsonb(x)) FROM w03_p2_control.ledger x) IS DISTINCT FROM ledger THEN RAISE EXCEPTION 'marker or ledger modified'; END IF;
 RAISE WARNING 'W03_P2_UNRELATED_LEDGER_PASS';
END $cases$;
ROLLBACK;

SELECT (to_regnamespace('w03_p2_control') IS NULL AND to_regnamespace('w03_p2_reference') IS NULL AND to_regnamespace('w03_p2_target') IS NULL AND to_regnamespace('w03_p2_empty') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role'))) AS w03_p2_removed;
