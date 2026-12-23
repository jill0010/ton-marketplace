-- W08-B3 isolated review only, AFTER the original activation and W04-W08 delta.
-- No login, usable membership, release row or exposed RPC. Reapplication must fail.
BEGIN;
CREATE ROLE w08_staging_projection NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE ROLE w08_staging_reader NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
CREATE SCHEMA w08_staging;
REVOKE ALL ON SCHEMA w08_staging FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA w08_staging TO w08_staging_reader,w08_staging_projection;
CREATE TABLE w08_staging.release (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 asset_key text NOT NULL CHECK(asset_key ~ '^telegram:chat:-[1-9][0-9]{0,18}$'),
 handle text NOT NULL CHECK(handle ~ '^@[a-z][a-z0-9_]{3,31}$'),
 product_id uuid NOT NULL, version bigint NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991)
);
ALTER TABLE w08_staging.release ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON w08_staging.release FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON w08_staging.release TO w08_staging_projection;
CREATE POLICY b3_release ON w08_staging.release FOR SELECT TO w08_staging_projection USING (true);

-- Only the NOLOGIN function owner evaluates the existing invoker gates.
-- Composite arguments and SELECT * inside eligible/current_listing_revision
-- require complete rows, restricted by asset_key to the one server release.
GRANT USAGE ON SCHEMA w04_official_private,w07_private,w08_private,public,v4_channel_admin_private TO w08_staging_projection;
GRANT SELECT ON w04_official_private.approved_sale_right,w04_official_private.evidence,
 w04_official_private.listing_revision TO w08_staging_projection;
GRANT SELECT(asset_key,product_id,kind,name,description,version,price_mode,price_units,published_at,grant_id)
 ON w04_official_private.official_catalog TO w08_staging_projection;
GRANT SELECT(asset_key,scope,source,observed_at,gift_slug,gift_title)
 ON w04_official_private.ownership_observation TO w08_staging_projection;
GRANT SELECT(asset_key,identity,verification_ref,sale_right_ref,version)
 ON w04_official_private.drafts TO w08_staging_projection;
GRANT SELECT(asset_key,draft_version,media_ref,name) ON w04_official_private.commercial TO w08_staging_projection;
GRANT SELECT(asset_key,public_handle,version,phase) ON w04_official_private.listing_hold TO w08_staging_projection;
-- W04 scope_valid plans this branch even for channels. No collection policy.
GRANT SELECT(asset_type,network,collection_address,enabled,verified_at)
 ON public.telegram_nft_collection_allowlist TO w08_staging_projection;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['approved_sale_right','evidence','listing_revision','official_catalog',
    'ownership_observation','drafts','commercial','listing_hold'] LOOP
  EXECUTE format('CREATE POLICY b3_one ON w04_official_private.%I FOR SELECT TO w08_staging_projection
    USING (asset_key=(SELECT asset_key FROM w08_staging.release))',t);
 END LOOP;
END $$;
GRANT SELECT(product_id) ON w07_private.orders TO w08_staging_projection;
GRANT SELECT(id) ON public.products TO w08_staging_projection;
GRANT SELECT(chat_id,username) ON public.v4_offchain_channels TO w08_staging_projection;
GRANT SELECT(id,withdrawn_at,username) ON v4_channel_admin_private.asset_intake TO w08_staging_projection;
GRANT SELECT(intake_id) ON v4_channel_admin_private.asset_manual_publication TO w08_staging_projection;
CREATE POLICY b3_conflict ON w07_private.orders FOR SELECT TO w08_staging_projection
 USING (product_id=(SELECT product_id FROM w08_staging.release));
CREATE POLICY b3_conflict ON public.products FOR SELECT TO w08_staging_projection
 USING (id::text=(SELECT product_id::text FROM w08_staging.release));
CREATE POLICY b3_conflict ON public.v4_offchain_channels FOR SELECT TO w08_staging_projection
 USING (EXISTS(SELECT FROM w08_staging.release r
    WHERE r.asset_key='telegram:chat:'||chat_id OR r.handle='@'||lower(username)));
-- Any outstanding manual publication blocks W04 inventory even after rename.
CREATE POLICY b3_conflict ON v4_channel_admin_private.asset_intake FOR SELECT TO w08_staging_projection
 USING (withdrawn_at IS NULL);
CREATE POLICY b3_conflict ON v4_channel_admin_private.asset_manual_publication FOR SELECT TO w08_staging_projection
 USING (EXISTS(SELECT FROM v4_channel_admin_private.asset_intake i WHERE i.id=intake_id));

GRANT EXECUTE ON FUNCTION w08_private.catalog(jsonb),w08_private.eligible(text),w07_private.route(uuid),
 w04_official_private.current_listing_revision(text),w04_official_private.active_published_grant(text),
 w04_official_private.published_grant_ready(text,uuid),
 w04_official_private.publication_ready(text),w04_official_private.scope_valid(w04_official_private.approved_sale_right),
 w04_official_private.scope_json(w04_official_private.approved_sale_right),
 w04_official_private.identity(w04_official_private.evidence),
 w04_official_private.check_inventory(w04_official_private.evidence)
 TO w08_staging_projection;

-- Bind the installed predicates, owner IDs and RLS flags to this function,
-- not to a caller-settable session value. A restore needs fresh review.
DO $install$
DECLARE fingerprint text; before_edges jsonb; after_edges jsonb;
BEGIN
 -- The installer must not auto-inherit either new role. The five legacy
 -- relations and all new policy targets must already enforce row security.
 IF current_user<>session_user
 OR EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls))
 OR EXISTS(SELECT FROM pg_auth_members
    WHERE (roleid IN ('w08_staging_projection'::regrole,'w08_staging_reader'::regrole)
      AND NOT(member=current_user::regrole AND admin_option AND NOT inherit_option AND NOT set_option))
       OR member IN ('w08_staging_projection'::regrole,'w08_staging_reader'::regrole))
 OR EXISTS(SELECT FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
    WHERE p.polroles=ARRAY['w08_staging_projection'::regrole::oid] AND NOT c.relrowsecurity)
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.telegram_nft_collection_allowlist'::regclass)
 THEN RAISE EXCEPTION 'W08_INSTALL_HOLD'; END IF;
 fingerprint:=(SELECT encode(sha256(convert_to(string_agg(
      concat_ws('|',c.oid,c.relowner,c.relrowsecurity,p.polname,p.polcmd,p.polroles,
        p.polpermissive,p.polqual),',' ORDER BY p.oid),'UTF8')),'hex')
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
    WHERE p.polroles=ARRAY['w08_staging_projection'::regrole::oid]);
 IF fingerprint IS NULL OR fingerprint !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'W08_INSTALL_HOLD'; END IF;
 -- Inline one quoted literal. No custom GUC, parameter grant or session fallback.
 EXECUTE format($definition$
CREATE FUNCTION w08_staging.catalog() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' SET row_security=on AS $$
DECLARE rel regclass; r w08_staging.release; cutoff bigint; item jsonb; ts bigint;
BEGIN
 IF session_user <> 'w08_staging_reader' OR current_user <> 'w08_staging_projection'
    OR current_setting('transaction_read_only')<>'on'
    OR current_setting('transaction_isolation')<>'repeatable read' THEN
  RAISE EXCEPTION 'W08_HOLD';
 END IF;
 -- Reject even a same-name policy replacement or a narrowed predicate.
 IF (SELECT encode(sha256(convert_to(string_agg(
      concat_ws('|',c.oid,c.relowner,c.relrowsecurity,p.polname,p.polcmd,p.polroles,
        p.polpermissive,p.polqual),',' ORDER BY p.oid),'UTF8')),'hex')
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
    WHERE p.polroles=ARRAY['w08_staging_projection'::regrole::oid])
    IS DISTINCT FROM %L THEN RAISE EXCEPTION 'W08_HOLD'; END IF;
 -- A filtered-out conflict or price revision must never look like absence.
 FOREACH rel IN ARRAY ARRAY['public.products','public.v4_offchain_channels',
   'v4_channel_admin_private.asset_intake','v4_channel_admin_private.asset_manual_publication',
   'w07_private.orders','w04_official_private.listing_revision']::regclass[] LOOP
  IF NOT row_security_active(rel) OR NOT EXISTS(SELECT FROM pg_policy
   WHERE polrelid=rel AND polname IN ('b3_one','b3_conflict') AND polcmd='r'
   AND polroles=ARRAY[current_user::regrole::oid] AND polpermissive)
   OR EXISTS(SELECT FROM pg_policy WHERE polrelid=rel AND NOT polpermissive
    AND polcmd IN ('r','*') AND (0=ANY(polroles) OR current_user::regrole::oid=ANY(polroles))) THEN
    RAISE EXCEPTION 'W08_HOLD';
  END IF;
 END LOOP;
 SELECT * INTO r FROM w08_staging.release;
 IF NOT FOUND OR w04_official_private.active_published_grant(r.asset_key) IS NOT NULL THEN RETURN NULL; END IF;
 SELECT floor(extract(epoch FROM least(g.expires_at,e.sale_right_until,e.verified_until,
    o.observed_at+interval '5 minutes')))::bigint INTO cutoff
 FROM w04_official_private.official_catalog p
 JOIN w04_official_private.approved_sale_right g USING(asset_key,grant_id)
 JOIN w04_official_private.evidence e USING(asset_key)
 JOIN w04_official_private.ownership_observation o USING(asset_key)
 JOIN w04_official_private.listing_hold h USING(asset_key)
 WHERE p.asset_key=r.asset_key AND p.product_id=r.product_id AND p.kind='channel'
   AND g.kind=p.kind AND p.name=r.handle AND g.public_handle=r.handle
   AND o.source='telegram_creator' AND h.phase='published';
 IF cutoff IS NULL THEN RETURN NULL; END IF;
 SELECT x INTO item FROM w08_private.catalog(jsonb_build_object(r.product_id::text,r.version)) AS c(x)
 WHERE x->>'priceMode'='fixed_gram' AND x->>'kind'='channel' AND x->>'title'=r.handle
 AND x->>'productId'=r.product_id::text AND x->'version'=to_jsonb(r.version);
 ts:=ceil(extract(epoch FROM clock_timestamp()))::bigint;
 IF item IS NULL OR cutoff<=ts THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('now',ts,'until',cutoff,'listing',jsonb_build_object(
   'productId',r.product_id,'version',r.version,'kind','channel','title',r.handle,
   'description','','state','listed','listedAt',item->'listedAt',
   'priceMode','fixed_gram','priceUnits',item->>'priceUnits'));
END $$;
$definition$,fingerprint);
 REVOKE ALL ON FUNCTION w08_staging.catalog() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION w08_staging.catalog() TO w08_staging_reader;

 -- PG17 automatically gives a non-superuser creator ADMIN only. Preserve both
 -- original rows byte-for-byte, including the grantor. No ambient SET/USAGE.
 SELECT jsonb_agg(to_jsonb(m) ORDER BY m.oid) INTO before_edges
 FROM pg_catalog.pg_auth_members m
 WHERE roleid IN ('w08_staging_projection'::regrole,'w08_staging_reader'::regrole)
    OR member IN ('w08_staging_projection'::regrole,'w08_staging_reader'::regrole);
 IF jsonb_array_length(before_edges) IS DISTINCT FROM 2
 OR pg_has_role(current_user,'w08_staging_projection','SET, USAGE')
 OR pg_has_role(current_user,'w08_staging_reader','SET, USAGE')
 OR has_schema_privilege('w08_staging_projection','w08_staging','CREATE')
 THEN RAISE EXCEPTION 'W08_OWNER_PRECHECK_HOLD'; END IF;

 -- Local rollback-only rehearsal. A real exception requires separate approval.
 -- One self-granted SET option on the projection only. Never switch roles.
 GRANT CREATE ON SCHEMA w08_staging TO w08_staging_projection;
 GRANT w08_staging_projection TO CURRENT_USER WITH ADMIN FALSE, INHERIT FALSE, SET TRUE GRANTED BY CURRENT_USER;
 ALTER FUNCTION w08_staging.catalog() OWNER TO w08_staging_projection;
 REVOKE w08_staging_projection FROM CURRENT_USER GRANTED BY CURRENT_USER RESTRICT;
 REVOKE CREATE ON SCHEMA w08_staging FROM w08_staging_projection RESTRICT;

 SELECT jsonb_agg(to_jsonb(m) ORDER BY m.oid) INTO after_edges
 FROM pg_catalog.pg_auth_members m
 WHERE roleid IN ('w08_staging_projection'::regrole,'w08_staging_reader'::regrole)
    OR member IN ('w08_staging_projection'::regrole,'w08_staging_reader'::regrole);
 IF after_edges IS DISTINCT FROM before_edges
 OR pg_has_role(current_user,'w08_staging_projection','SET, USAGE')
 OR pg_has_role(current_user,'w08_staging_reader','SET, USAGE')
 OR has_schema_privilege('w08_staging_projection','w08_staging','CREATE')
 OR has_schema_privilege('w08_staging_reader','w08_staging','CREATE')
 OR EXISTS(SELECT FROM pg_roles WHERE rolname IN ('w08_staging_projection','w08_staging_reader')
   AND (rolcanlogin OR rolinherit OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolsuper))
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid='w08_staging.catalog()'::regprocedure
   AND proowner='w08_staging_projection'::regrole AND prosecdef
   AND has_function_privilege('w08_staging_reader',oid,'EXECUTE')
   AND NOT EXISTS(SELECT FROM aclexplode(proacl) a
     WHERE a.grantee NOT IN (proowner,'w08_staging_reader'::regrole::oid)
        OR (a.grantee='w08_staging_reader'::regrole::oid AND a.is_grantable)))
 THEN RAISE EXCEPTION 'W08_OWNER_RESTORE_HOLD'; END IF;
END $install$;
-- Reject an unexpected default privilege (including one inherited via PUBLIC).
DO $$
BEGIN
 IF EXISTS(SELECT FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
   WHERE n.nspname IN ('w08_staging','w04_official_private','w05_private','w06_private',
     'w07_private','w08_private','public','v4_channel_admin_private') AND t.relkind IN ('r','p','m','v')
   AND (has_any_column_privilege('w08_staging_reader',t.oid,'SELECT,INSERT,UPDATE,REFERENCES')
     OR has_table_privilege('w08_staging_reader',t.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN')))
 OR EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname IN ('w08_staging','w04_official_private','w05_private','w06_private','w07_private','w08_private')
    AND p.oid<>'w08_staging.catalog()'::regprocedure
    AND has_function_privilege('w08_staging_reader',p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'W08_READER_ACL_HOLD'; END IF;
END $$;
ROLLBACK;
