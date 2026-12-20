#!/usr/bin/env python3
"""Fixed-scope planning and a source-only disposable transactional proof.
Never connects to a database or emits a hosted installer.
"""
import hashlib
import importlib.util
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("authlab", HERE/"w03-auth-dependency-rehearsal.py")
lab = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
TARGETS = (
    "v4_ops_private.auth_session",
    "v4_ops_private.member_for_basic_session",
    "v4_ops_private.member_for_session",
    "public.v4_ops_legacy_root_access",
)
NATIVE = {"auth.uid", "auth.jwt"}
DEPENDENCIES = {
    "auth.sessions", "public.v4_admin_controls", "public.v4_premium_fast_receipts",
    "public.v4_premium_stablecoin_invoices", "v4_ops_private.fast_session_policy",
    "v4_ops_private.fast_sessions", "v4_ops_private.members", "v4_ops_private.sessions",
    "v4_ops_private.wallet_login_policy", "v4_ops_private.wallet_proofs",
    "v4_ops_private.wallet_step_policy", "v4_ops_private.wallet_step_receipts",
}
BASE = {"products","ton_proof_challenges","premium_orders","premium_payments",
        "premium_pricing","premium_order_logs","premium_delivery_logs"}
APP = {n for _, n in lab.SOURCE}
STATES = {"missing", "unknown", "reviewed_predecessor", "candidate", "native_verified"}

def classify(base, relations, functions, *, physical_review=False, ledger_review=False,
             target_binding=False):
    """Normalized operator assessment only. Source matches do not prove ACL,
    signature, dependency or identity equivalence. Never returns approval."""
    if (set(base) != BASE or set(relations) != DEPENDENCIES or set(functions) != APP|NATIVE
        or any(type(v) is not bool for v in (*base.values(), *relations.values()))
        or any(v not in STATES for v in functions.values())
        or any(type(v) is not bool for v in (physical_review, ledger_review, target_binding))):
        raise ValueError("invalid fixed-scope assessment")
    if not all(base.values()) or not all(relations.values()) or "missing" in functions.values():
        return "BLOCKED_FOUNDATION_REQUIRED"
    if any(functions[n] != "native_verified" for n in NATIVE) or any(
        functions[n] != "candidate" for n in APP-set(TARGETS)
    ) or any(functions[n] not in {"reviewed_predecessor","candidate"} for n in TARGETS):
        return "BLOCKED_UNKNOWN_DRIFT"
    if not (physical_review and ledger_review and target_binding):
        return "BLOCKED_REVIEW_AND_BINDING_REQUIRED"
    if all(functions[n]=="candidate" for n in TARGETS):
        return "NO_REPLACEMENT_CANDIDATE_VERIFY_ONLY"
    return "REVIEWED_FORWARD_CANDIDATE_APPROVAL_REQUIRED"

def classify_initial(base, relations, functions, *, physical_review=False, ledger_review=False,
                     target_binding=False, closed_acl_review=False):
    """A distinct all-absent bootstrap path; never a replacement or approval.
    Boolean inputs summarize independent review, not mere object existence.
    No hosted SQL, root ID, credentials or connection are accepted.
    """
    # Keep the original replacement classifier and exact input checks intact.
    classify(base, relations, functions, physical_review=physical_review,
             ledger_review=ledger_review, target_binding=target_binding)
    if type(closed_acl_review) is not bool:
        raise ValueError("invalid closed ACL assessment")
    if not all(base.values()) or not all(relations.values()) or any(
            functions[n] == "missing" for n in NATIVE):
        return "BLOCKED_FOUNDATION_REQUIRED"
    if any(functions[n] != "native_verified" for n in NATIVE):
        return "BLOCKED_UNKNOWN_DRIFT"
    if any(functions[n] not in {"missing", "candidate", "reviewed_predecessor"} for n in APP):
        return "BLOCKED_UNKNOWN_DRIFT"
    missing = {n for n in APP if functions[n] == "missing"}
    if not missing:
        return "USE_EXISTING_FORWARD_CLASSIFIER"
    if missing != APP:
        return "BLOCKED_PARTIAL_APPLICATION_FOUNDATION"
    if not all((physical_review, ledger_review, target_binding, closed_acl_review)):
        return "BLOCKED_REVIEW_AND_BINDING_REQUIRED"
    return "CLOSED_INITIAL_CANDIDATE_APPROVAL_REQUIRED"


# Exact source-reviewed call graph. This is not a general SQL parser; the
# extractor independently pins every input Git blob and rejects ambiguity.
APP_CALLS = {
    "v4_ops_private.auth_session": set(),
    "v4_ops_private.formal_session": {"v4_ops_private.auth_session"},
    "v4_ops_private.proved_wallet": {"v4_ops_private.formal_session"},
    "v4_ops_private.recent_native_totp": set(),
    "v4_ops_private.member_for_basic_session": {"v4_ops_private.formal_session", "v4_ops_private.proved_wallet"},
    "v4_ops_private.member_for_session": {"v4_ops_private.member_for_basic_session", "v4_ops_private.formal_session", "v4_ops_private.recent_native_totp"},
    "public.v4_ops_legacy_wallet_admission": {"v4_ops_private.formal_session", "v4_ops_private.member_for_session", "v4_ops_private.member_for_basic_session"},
    "public.v4_ops_legacy_root_access": {"v4_ops_private.formal_session", "public.v4_ops_legacy_wallet_admission", "v4_ops_private.member_for_session", "v4_ops_private.member_for_basic_session"},
    "public.is_premium_admin": {"public.v4_ops_legacy_root_access"},
    "public.v4_catalog_item_visible": set(),
    "public.v4_guard_premium_fast_order": set(),
    "public.v4_premium_ton_only_order_guard": set(),
}
PARAMS = {"public.v4_ops_legacy_root_access": "p_sensitive boolean",
          "public.v4_ops_legacy_wallet_admission": "p_sensitive boolean",
          "public.v4_catalog_item_visible": "p_item text"}
RETURN_TYPES = {
    "v4_ops_private.auth_session": "uuid",
    "v4_ops_private.formal_session": "uuid",
    "v4_ops_private.proved_wallet": "text",
    "v4_ops_private.recent_native_totp": "boolean",
    "v4_ops_private.member_for_basic_session": "v4_ops_private.members",
    "v4_ops_private.member_for_session": "v4_ops_private.members",
    "public.v4_ops_legacy_wallet_admission": "boolean",
    "public.v4_ops_legacy_root_access": "boolean",
    "public.is_premium_admin": "boolean",
    "public.v4_catalog_item_visible": "boolean",
    "public.v4_guard_premium_fast_order": "trigger",
    "public.v4_premium_ton_only_order_guard": "trigger",
}


def closed_source_order(definitions):
    """Validate reviewed signatures, source call graph and external references.
    Returns names only, in the fixed dependency-first order. No root literal.
    """
    lab.require(set(definitions)==APP==set(APP_CALLS)==set(RETURN_TYPES),"closed function scope changed")
    seen=set()
    external=set()
    for _,n in lab.SOURCE:
        d=definitions[n]
        lab.require(d["name"]==n and " ".join(d["args"].split()).lower()==PARAMS.get(n,""),
                    "closed source signature drift")
        ret=re.match(r"\s*returns\s+([a-z_][a-z_0-9.]*)\b",d["header"],re.I)
        lab.require(ret is not None and ret[1].lower()==RETURN_TYPES[n],"closed return type drift")
        references=set(re.findall(r"\b(?:public|auth|v4_ops_private)\.[a-z_][a-z_0-9]*\b",
                                  d["header"]+" "+d["body"],re.I))
        references={r.lower() for r in references}
        calls=references&APP
        lab.require(calls==APP_CALLS[n] and calls<=seen,"closed call graph drift or wrong order")
        lab.require(references<=APP|NATIVE|DEPENDENCIES,"unreviewed closed dependency")
        external.update(references-APP)
        seen.add(n)
    lab.require(seen==APP and external==NATIVE|DEPENDENCIES,"closed dependency coverage changed")
    return tuple(n for _,n in lab.SOURCE)


def signature(n):
    schema, name = n.split(".")
    args = {"v4_ops_legacy_root_access":"boolean",
            "v4_ops_legacy_wallet_admission":"boolean",
            "v4_catalog_item_visible":"text"}.get(name,"")
    return lab.SCHEMAS[schema]+"."+name+"("+args+")"

def q(s):
    return "'"+s.replace("'","''")+"'"

def body_digest(ddl):
    body=ddl.split("$w03_source$")
    lab.require(len(body)==3,"bad delimiter")
    return hashlib.sha256(body[1].encode()).hexdigest()

def predecessor(definition):
    # Fabricated fail-closed predecessor, not copied historical source.
    t=dict(definition)
    t["body"]=("\nBEGIN RETURN false; -- "+lab.ROOT_FIXTURE+"\nEND\n"
        if t["name"]=="public.v4_ops_legacy_root_access" else "\nBEGIN RETURN NULL; END\n")
    return t


def render_closed_bootstrap(ds, current):
    """Exercise *initial* CREATE-only closed installation in the existing
    rollback-only laboratory, before its separate synthetic behavior grants.
    Not a destination-specific installer; no real ACL/identity input.
    """
    order=closed_source_order(ds)
    names="ARRAY["+ ", ".join(q(lab.SCHEMAS[n.split(".")[0]]+"."+n.split(".")[1])
                              for n in order)+"]::text[]"
    native="ARRAY["+ ", ".join(q(signature(n)) for n in sorted(NATIVE))+"]::text[]"
    relations="ARRAY["+ ", ".join(q(lab.SCHEMAS[n.split(".")[0]]+"."+n.split(".")[1])
                                   for n in sorted(DEPENDENCIES))+"]::text[]"
    # Check names, not only expected signature: a conflicting overload must
    # prevent initial creation. Check all prerequisites before the first CREATE.
    collision=f"""EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
        WHERE ns.nspname||'.'||p.proname=ANY({names}))"""
    chunks=[f"""
CREATE FUNCTION w03_authlab_private.fixture_install_closed(p_inject boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $closed$
DECLARE changed integer:=0; oid_value oid; role_name text;
BEGIN
 IF current_database()<>'postgres'
    OR current_setting('w03.auth_dependency_lab',true) IS DISTINCT FROM 'isolated-source-only-proof'
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper)
    OR NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='w03_authlab_private' AND nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user))
 THEN RAISE EXCEPTION 'W03_CLOSED_ISOLATION_REQUIRED'; END IF;
 PERFORM pg_advisory_xact_lock(308703,48);
 IF EXISTS(SELECT 1 FROM unnest({native}) s WHERE to_regprocedure(s) IS NULL)
    OR EXISTS(SELECT 1 FROM unnest({relations}) s WHERE to_regclass(s) IS NULL)
 THEN RAISE EXCEPTION 'W03_CLOSED_DEPENDENCY_MISSING'; END IF;
 IF {collision} THEN RAISE EXCEPTION 'W03_CLOSED_NAME_COLLISION'; END IF;
"""]
    for n in order:
        ddl=current[n]
        lab.require(ddl.startswith("CREATE OR REPLACE FUNCTION ") and "$closed_ddl$" not in ddl,
                    "unexpected closed DDL shape")
        ddl=ddl.replace("CREATE OR REPLACE FUNCTION ","CREATE FUNCTION ",1)
        sig=signature(n)
        ret=RETURN_TYPES[n]
        if "." in ret:
            schema,typ=ret.split(".")
            ret=lab.SCHEMAS[schema]+"."+typ
        definer="true" if "security definer" in ds[n]["header"].lower() else "false"
        chunks.append(f"""
 EXECUTE $closed_ddl${ddl}$closed_ddl$;
 REVOKE ALL ON FUNCTION {sig} FROM PUBLIC,anon,authenticated,service_role;
 oid_value:=to_regprocedure({q(sig)});
 IF oid_value IS NULL OR NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=oid_value
     AND p.prokind='f' AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)
     AND p.prorettype=to_regtype({q(ret)}) AND p.prosecdef={definer}
     AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')={q(body_digest(ddl))}
     AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
                    WHERE a.grantee<>p.proowner AND a.privilege_type='EXECUTE'))
 THEN RAISE EXCEPTION 'W03_CLOSED_FUNCTION_METADATA'; END IF;
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(role_name,oid_value,'EXECUTE')
   THEN RAISE EXCEPTION 'W03_CLOSED_EXECUTE_LEAK'; END IF;
 END LOOP;
 changed:=changed+1;
 IF p_inject AND changed=1 THEN RAISE EXCEPTION 'W03_CLOSED_INJECTED_FAILURE'; END IF;
""")
    chunks.append(f"""
 IF changed<>12 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
            WHERE ns.nspname||'.'||p.proname=ANY({names}))<>12
 THEN RAISE EXCEPTION 'W03_CLOSED_FUNCTION_COUNT'; END IF;
 RETURN changed;
END $closed$;
REVOKE ALL ON FUNCTION w03_authlab_private.fixture_install_closed(boolean) FROM PUBLIC,anon,authenticated,service_role;

DO $closed_proof$
DECLARE before_native jsonb; before_relations jsonb;
BEGIN
 SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid) INTO before_native
   FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest({native}) s);
 SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid) INTO before_relations
   FROM pg_class c WHERE c.oid IN (SELECT to_regclass(s) FROM unnest({relations}) s);
 IF jsonb_array_length(before_native) IS DISTINCT FROM 2 OR jsonb_array_length(before_relations) IS DISTINCT FROM 12
 THEN RAISE EXCEPTION 'W03_CLOSED_PRECONDITION'; END IF;
 BEGIN
   PERFORM w03_authlab_private.fixture_install_closed(true);
   RAISE EXCEPTION 'closed injection unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'W03_CLOSED_INJECTED_FAILURE' THEN RAISE; END IF;
 END;
 IF {collision} THEN RAISE EXCEPTION 'W03_CLOSED_PARTIAL_AFTER_ROLLBACK'; END IF;
 BEGIN
   DROP FUNCTION w03_authlab_auth.uid();
   PERFORM w03_authlab_private.fixture_install_closed();
   RAISE EXCEPTION 'missing native helper admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'W03_CLOSED_DEPENDENCY_MISSING' THEN RAISE; END IF;
 END;
 BEGIN
   DROP TABLE w03_authlab_public.v4_admin_controls;
   PERFORM w03_authlab_private.fixture_install_closed();
   RAISE EXCEPTION 'missing relation admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'W03_CLOSED_DEPENDENCY_MISSING' THEN RAISE; END IF;
 END;
 IF {collision} THEN RAISE EXCEPTION 'W03_CLOSED_MISSING_DEPENDENCY_PARTIAL'; END IF;
 BEGIN
   CREATE FUNCTION w03_authlab_private.auth_session() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
   PERFORM w03_authlab_private.fixture_install_closed();
   RAISE EXCEPTION 'partial foundation admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'W03_CLOSED_NAME_COLLISION' THEN RAISE; END IF;
 END;
 BEGIN
   CREATE FUNCTION w03_authlab_private.auth_session(integer) RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
   PERFORM w03_authlab_private.fixture_install_closed();
   RAISE EXCEPTION 'overload collision admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'W03_CLOSED_NAME_COLLISION' THEN RAISE; END IF;
 END;
 IF {collision} THEN RAISE EXCEPTION 'W03_CLOSED_COLLISION_NOT_REVERSED'; END IF;
 IF w03_authlab_private.fixture_install_closed()<>12 THEN RAISE EXCEPTION 'W03_CLOSED_INSTALL_COUNT'; END IF;
 BEGIN
   PERFORM w03_authlab_private.fixture_install_closed();
   RAISE EXCEPTION 'closed initial replay admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'W03_CLOSED_NAME_COLLISION' THEN RAISE; END IF;
 END;
 IF before_native IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.oid)
     FROM pg_proc p WHERE p.oid IN (SELECT to_regprocedure(s) FROM unnest({native}) s))
    OR before_relations IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.oid)
     FROM pg_class c WHERE c.oid IN (SELECT to_regclass(s) FROM unnest({relations}) s))
 THEN RAISE EXCEPTION 'W03_CLOSED_UNRELATED_CATALOG_CHANGE'; END IF;
END $closed_proof$;
SELECT true AS w03_closed_initial_bootstrap_proved;
""")
    return "\n".join(chunks)


def render(predecessors=None):
    ds=lab.definitions()
    current={n:lab.emit(ds[n]) for n in APP}
    old={n:lab.emit(predecessor(ds[n])) for n in TARGETS}
    if predecessors is not None:
        # Internal offline historical-source proof only; no CLI input.
        lab.require(set(predecessors)==set(TARGETS),"bad predecessor scope")
        old={n:lab.emit(predecessors[n]) for n in TARGETS}
    for n in TARGETS:
        lab.require(body_digest(old[n])!=body_digest(current[n]),"identical predecessor")
    lookups="ARRAY["+ ", ".join(q(signature(n)) for n in sorted(APP|NATIVE)) +"]::text[]"
    rnames=DEPENDENCIES|{"public.premium_orders"}
    rels=", ".join(q(lab.SCHEMAS[n.split(".")[0]]+"."+n.split(".")[1]) for n in sorted(rnames))
    rel_array="ARRAY["+rels+"]::text[]"
    check=(HERE/"w03-auth-dependency-check.sql").read_text()
    prefix, suffix=check.split("-- Valid native AAL2",1)
    chunks=[(HERE/"w03-auth-dependency-fixture.sql").read_text(),
            render_closed_bootstrap(ds,current), prefix]
    # Trusted manifest captured ONLY from the known candidate synthetic setup,
    # after fixture ACLs. Never trust an unreviewed live baseline.
    chunks.append(f"""
CREATE FUNCTION w03_authlab_private.fixture_metadata() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $catalog$
 SELECT jsonb_build_object(
   'functions',(SELECT jsonb_agg(jsonb_build_array(s, to_jsonb(p)-'prosrc') ORDER BY s)
     FROM unnest({lookups}) s LEFT JOIN pg_proc p ON p.oid=to_regprocedure(s)),
   'relations',(SELECT jsonb_agg(jsonb_build_array(s,to_jsonb(c),
       (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.attnum) FROM pg_attribute a
        WHERE a.attrelid=c.oid AND a.attnum>0)) ORDER BY s)
     FROM unnest({rel_array}) s LEFT JOIN pg_class c ON c.oid=to_regclass(s)),
   'schemas',(SELECT jsonb_agg(to_jsonb(n) ORDER BY n.nspname) FROM pg_namespace n
     WHERE n.nspname IN ('w03_authlab_public','w03_authlab_auth','w03_authlab_private')),
   'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.oid),'[]'::jsonb)
     FROM pg_policy p WHERE p.polrelid IN (SELECT to_regclass(s) FROM unnest({rel_array}) s)),
   'triggers',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.oid),'[]'::jsonb)
     FROM pg_trigger t WHERE t.tgrelid IN (SELECT to_regclass(s) FROM unnest({rel_array}) s))
 );
$catalog$;
REVOKE ALL ON FUNCTION w03_authlab_private.fixture_metadata() FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION w03_authlab_private.fixture_bodies() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $catalog$
 SELECT jsonb_object_agg(s, encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'))
 FROM unnest({lookups}) s LEFT JOIN pg_proc p ON p.oid=to_regprocedure(s);
$catalog$;
REVOKE ALL ON FUNCTION w03_authlab_private.fixture_bodies() FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE w03_authlab_private.fixture_manifest(metadata jsonb NOT NULL, bodies jsonb NOT NULL);
REVOKE ALL ON w03_authlab_private.fixture_manifest FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO w03_authlab_private.fixture_manifest
 SELECT w03_authlab_private.fixture_metadata(),w03_authlab_private.fixture_bodies();
""")
    target_values="ARRAY["+ ", ".join(q(signature(n)) for n in TARGETS)+"]::text[]"
    chunks.append(f"""
CREATE FUNCTION w03_authlab_private.fixture_apply_forward(p_inject boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $apply$
DECLARE expected jsonb; candidate jsonb; actual jsonb; s text; changed integer:=0;
BEGIN
 IF current_database()<>'postgres'
    OR current_setting('w03.auth_dependency_lab',true) IS DISTINCT FROM 'isolated-source-only-proof'
    OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper)
    OR NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='w03_authlab_private' AND nspowner=(SELECT oid FROM pg_roles WHERE rolname=current_user))
 THEN RAISE EXCEPTION 'W03_FORWARD_ISOLATION_REQUIRED'; END IF;
 -- Local lock coordinate only; not a hosted DDL locking protocol.
 PERFORM pg_advisory_xact_lock(308703,48);
 SELECT metadata,bodies INTO STRICT expected,candidate FROM w03_authlab_private.fixture_manifest;
 IF expected IS DISTINCT FROM w03_authlab_private.fixture_metadata()
 THEN RAISE EXCEPTION 'W03_FORWARD_METADATA_DRIFT'; END IF;
 actual:=w03_authlab_private.fixture_bodies();
 FOREACH s IN ARRAY {lookups} LOOP
   IF NOT s=ANY({target_values}) AND (actual->>s) IS DISTINCT FROM (candidate->>s)
   THEN RAISE EXCEPTION 'W03_FORWARD_DEPENDENCY_DRIFT'; END IF;
 END LOOP;
""")
    for n in TARGETS:
        sig=q(signature(n)); before=q(body_digest(old[n])); after=q(body_digest(current[n]))
        chunks.append(f" IF coalesce(actual->>{sig},'') NOT IN ({before},{after}) OR (candidate->>{sig}) IS DISTINCT FROM {after} THEN RAISE EXCEPTION 'W03_FORWARD_SOURCE_UNKNOWN'; END IF;")
    for n in TARGETS:
        sig=q(signature(n)); before=q(body_digest(old[n]))
        lab.require("$forward_ddl$" not in current[n],"unexpected delimiter")
        chunks.append(f"""
 IF actual->>{sig}={before} THEN
  EXECUTE $forward_ddl$"""+current[n]+"""$forward_ddl$;
  changed:=changed+1;
  IF p_inject AND changed=1 THEN RAISE EXCEPTION 'W03_FORWARD_INJECTED_FAILURE'; END IF;
 END IF;""")
    chunks.append("""
 IF expected IS DISTINCT FROM w03_authlab_private.fixture_metadata()
    OR candidate IS DISTINCT FROM w03_authlab_private.fixture_bodies()
 THEN RAISE EXCEPTION 'W03_FORWARD_POSTCONDITION'; END IF;
 RETURN changed;
END $apply$;
REVOKE ALL ON FUNCTION w03_authlab_private.fixture_apply_forward(boolean) FROM PUBLIC,anon,authenticated,service_role;
""")
    chunks.extend(old[n] for n in TARGETS)
    chunks.append("""
DO $test$ DECLARE before_state jsonb:=w03_authlab_private.fixture_bodies();
BEGIN
 BEGIN
   PERFORM w03_authlab_private.fixture_apply_forward(true);
   RAISE EXCEPTION 'injection unexpectedly succeeded';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'W03_FORWARD_INJECTED_FAILURE' THEN RAISE; END IF;
 END;
 IF before_state IS DISTINCT FROM w03_authlab_private.fixture_bodies()
 THEN RAISE EXCEPTION 'partial replacement not rolled back'; END IF;
 BEGIN
   GRANT EXECUTE ON FUNCTION w03_authlab_public.v4_ops_legacy_root_access(boolean) TO anon;
   PERFORM w03_authlab_private.fixture_apply_forward();
   RAISE EXCEPTION 'ACL drift admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'W03_FORWARD_METADATA_DRIFT' THEN RAISE; END IF;
 END;
 BEGIN
   ALTER TABLE w03_authlab_private.members ADD COLUMN fixture_drift boolean;
   PERFORM w03_authlab_private.fixture_apply_forward();
   RAISE EXCEPTION 'relation drift admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'W03_FORWARD_METADATA_DRIFT' THEN RAISE; END IF;
 END;
 BEGIN
   DROP FUNCTION w03_authlab_private.member_for_session();
   PERFORM w03_authlab_private.fixture_apply_forward();
   RAISE EXCEPTION 'missing target admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'W03_FORWARD_METADATA_DRIFT' THEN RAISE; END IF;
 END;
 IF before_state IS DISTINCT FROM w03_authlab_private.fixture_bodies()
 THEN RAISE EXCEPTION 'drift probe failed to restore source'; END IF;
END $test$;
""")
    drift=dict(predecessor(ds[TARGETS[0]]))
    drift["body"]="\nBEGIN RETURN NULL; /* unexpected fixture */ END\n"
    chunks.append("""
DO $test$ DECLARE before_state jsonb:=w03_authlab_private.fixture_bodies();
BEGIN
 BEGIN
   EXECUTE $drift$"""+lab.emit(drift)+"""$drift$;
   PERFORM w03_authlab_private.fixture_apply_forward();
   RAISE EXCEPTION 'unknown source admitted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM <> 'W03_FORWARD_SOURCE_UNKNOWN' THEN RAISE; END IF;
 END;
 IF before_state IS DISTINCT FROM w03_authlab_private.fixture_bodies() THEN RAISE EXCEPTION 'source drift probe not reversed'; END IF;
 IF w03_authlab_private.fixture_apply_forward()<>4 THEN RAISE EXCEPTION 'four replacements expected'; END IF;
 IF w03_authlab_private.fixture_apply_forward()<>0 THEN RAISE EXCEPTION 'candidate replay was not a no-op'; END IF;
END $test$;
""")
    chunks.extend(old[n] for n in TARGETS[1:])
    chunks.append("""
DO $test$ BEGIN
 IF w03_authlab_private.fixture_apply_forward()<>3 THEN RAISE EXCEPTION 'mixed baseline expected three replacements'; END IF;
 IF w03_authlab_private.fixture_apply_forward()<>0 THEN RAISE EXCEPTION 'mixed replay was not a no-op'; END IF;
END $test$;
SELECT true AS w03_authorization_forward_proved;
""")
    chunks.append("-- Valid native AAL2"+suffix)
    sql="\n".join(chunk.strip() for chunk in chunks)
    lab.require(sql.rstrip().endswith("ROLLBACK;"),"missing rollback")
    lab.require(set(lab.UUID.findall(sql)) <= {lab.ROOT_FIXTURE,
      "10000000-0000-4000-8000-000000000002",
      *("20000000-0000-4000-8000-00000000000"+str(i) for i in range(1,6)),
      *("30000000-0000-4000-8000-00000000000"+str(i) for i in range(1,4))},"unexpected identity")
    return sql

if __name__=="__main__":
    lab.require(sys.argv[1:]==[],"source-only lab; no arguments")
    print(render(),end="")
