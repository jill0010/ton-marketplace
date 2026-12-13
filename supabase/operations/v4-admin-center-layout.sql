BEGIN;
-- Closed presentation schema. Never accept arbitrary links, CSS, HTML,
-- business gates, wallet parameters or monetary settings.
CREATE FUNCTION v4_ops_private.valid_layout(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN false;END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>4 OR NOT (p ?& ARRAY['density','header','footer','brand_line'])
 OR jsonb_typeof(p->'density') IS DISTINCT FROM 'string' OR p->>'density' NOT IN ('compact','standard','relaxed')
 OR jsonb_typeof(p->'header') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'footer') IS DISTINCT FROM 'array'
 OR jsonb_typeof(p->'brand_line') IS DISTINCT FROM 'boolean' THEN RETURN false;END IF;
 RETURN jsonb_array_length(p->'header')=3 AND p->'header' @> '["channels","premium","ads"]'::jsonb
 AND jsonb_array_length(p->'footer')=5 AND p->'footer' @> '["auctions","about","terms","privacy","support"]'::jsonb;
END $fn$;
CREATE TABLE v4_ops_private.layout_releases(
 version bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 config jsonb NOT NULL CHECK(v4_ops_private.valid_layout(config)),
 actor uuid,reason text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE v4_ops_private.layout_state(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),revision bigint NOT NULL DEFAULT 0,
 version bigint NOT NULL REFERENCES v4_ops_private.layout_releases(version),
 draft jsonb NOT NULL CHECK(v4_ops_private.valid_layout(draft))
);
ALTER TABLE v4_ops_private.layout_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.layout_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.layout_releases,v4_ops_private.layout_state FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO v4_ops_private.layout_releases(config,reason) VALUES('{"density":"standard","header":["channels","premium","ads"],"footer":["auctions","about","terms","privacy","support"],"brand_line":true}','Bundled default presentation');
INSERT INTO v4_ops_private.layout_state(singleton,version,draft) SELECT true,version,config FROM v4_ops_private.layout_releases;
CREATE FUNCTION public.v4_public_layout() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT jsonb_build_object('version',r.version,'config',r.config)
 FROM v4_ops_private.layout_state s JOIN v4_ops_private.layout_releases r ON r.version=s.version WHERE s.singleton
$fn$;
CREATE FUNCTION public.v4_ops_layout_snapshot() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('system:read'=ANY(m.scopes)) THEN RAISE EXCEPTION 'LAYOUT_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 RETURN (SELECT jsonb_build_object('revision',s.revision,'version',s.version,'draft',s.draft,'published',r.config,
 'versions',(SELECT jsonb_agg(to_jsonb(h) ORDER BY h.version DESC) FROM (SELECT version,reason,created_at FROM v4_ops_private.layout_releases ORDER BY version DESC LIMIT 30) h))
 FROM v4_ops_private.layout_state s JOIN v4_ops_private.layout_releases r ON r.version=s.version WHERE s.singleton);
END $fn$;
CREATE FUNCTION public.v4_ops_layout_save(p_revision bigint,p_config jsonb,p_reason text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;prior jsonb;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root AND NOT ('system:read'=ANY(m.scopes) AND 'system:review'=ANY(m.scopes)) THEN RAISE EXCEPTION 'LAYOUT_ACCESS_DENIED' USING ERRCODE='42501';END IF;
 IF NOT v4_ops_private.valid_layout(p_config) OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'INVALID_LAYOUT';END IF;
 SELECT draft INTO prior FROM v4_ops_private.layout_state WHERE singleton AND revision=p_revision FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LAYOUT_REVISION_CONFLICT';END IF;
 UPDATE v4_ops_private.layout_state SET draft=p_config,revision=revision+1 WHERE singleton;
 PERFORM v4_ops_private.log(m.wallet,'layout_draft','1',jsonb_build_object('before',prior,'after',p_config,'reason',btrim(p_reason)));RETURN true;
END $fn$;
CREATE FUNCTION public.v4_ops_layout_publish(p_revision bigint,p_reason text,p_restore_version bigint DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;c jsonb;v bigint;
BEGIN
 m:=v4_ops_private.member_for_session();
 IF NOT m.is_root THEN RAISE EXCEPTION 'ROOT_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'REASON_REQUIRED';END IF;
 SELECT draft INTO c FROM v4_ops_private.layout_state WHERE singleton AND revision=p_revision FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LAYOUT_REVISION_CONFLICT';END IF;
 IF p_restore_version IS NOT NULL THEN SELECT config INTO STRICT c FROM v4_ops_private.layout_releases WHERE version=p_restore_version;END IF;
 IF NOT v4_ops_private.valid_layout(c) THEN RAISE EXCEPTION 'INVALID_LAYOUT';END IF;
 INSERT INTO v4_ops_private.layout_releases(config,actor,reason) VALUES(c,auth.uid(),btrim(p_reason)) RETURNING version INTO v;
 UPDATE v4_ops_private.layout_state SET draft=c,version=v,revision=revision+1 WHERE singleton;
 PERFORM v4_ops_private.log(m.wallet,'layout_publish',v::text,jsonb_build_object('restored_from',p_restore_version,'reason',btrim(p_reason)));RETURN v;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.valid_layout(jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.v4_public_layout(),public.v4_ops_layout_snapshot(),public.v4_ops_layout_save(bigint,jsonb,text),public.v4_ops_layout_publish(bigint,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_public_layout() TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_layout_snapshot(),public.v4_ops_layout_save(bigint,jsonb,text),public.v4_ops_layout_publish(bigint,text,bigint) TO authenticated;
COMMIT;
