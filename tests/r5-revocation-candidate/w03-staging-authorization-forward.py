#!/usr/bin/env python3
"""Fixed-scope planning and a source-only disposable transactional proof.
Never connects to a database or emits a hosted installer.
"""
import hashlib
import importlib.util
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
            "\n".join(current[n] for _,n in lab.SOURCE), prefix]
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
