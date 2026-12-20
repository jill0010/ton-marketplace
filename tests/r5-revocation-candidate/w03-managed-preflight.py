#!/usr/bin/env python3
"""Source-pinned P4 catalog-only review. No connection, DDL or credentials.

The SQL returns fixed booleans/counts, never rows or definitions. The two
existing migration guards and managed installer/rollback remain authoritative.
A positive review cannot authorize hosted installation, grants or deployment.
"""
import hashlib
import json
import re
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MANAGED = runpy.run_path(str(HERE/"w03-managed-render.py"))


def require(ok, message):
    if not ok:
        raise ValueError(message)


def distinct(rows):
    return list(dict.fromkeys(rows))


def keys(block):
    def arr(raw):
        return tuple(re.findall(r"'([a-z_0-9]+)'", raw))
    return [(m[1], arr(m[2]), arr(m[3])) if m[3] else (m[1], arr(m[2]))
            for m in re.finditer(
                r"\('([a-z_0-9.]+)',ARRAY\[((?:'[a-z_0-9]+',?)+)\]::text\[\]"
                r"(?:,ARRAY\[((?:'[a-z_0-9]+',?)+)\]::text\[\])?\)", block)]


def source_requirements():
    """Extract only the exact known VALUES lists from both frozen guards."""
    blocks=[]
    for name, digest in MANAGED["SOURCES"]:
        raw=(MANAGED["MIGRATIONS"]/name).read_bytes()
        require(hashlib.sha256(raw).hexdigest()==digest,"frozen P4 migration drift")
        text=raw.decode()
        require(text.count("END $preflight$;")==1,"preflight boundary drift")
        blocks.append(re.findall(r"FOR r IN SELECT \* FROM \(VALUES([\s\S]*?)\)"
                      r"\s+AS x\(relation_name,([^)]*)\) LOOP",text.split("END $preflight$;")[0]))
    w,r=blocks
    require([b[1] for b in w]==["key_column","column_name,expected_type","column_names"]
            and [b[1] for b in r]==["keys","column_name,expected_type","keys","keys,referenced_keys"],
            "frozen guard sections drift")
    col_pattern=r"\('([a-z_0-9.]+)','([a-z_0-9]+)','([^']+)'\)"
    cols=distinct(re.findall(col_pattern,w[1][0])+re.findall(col_pattern,r[1][0]))
    pk=distinct([(a,(b,)) for a,b in re.findall(r"\('([a-z_0-9.]+)','([a-z_0-9]+)'\)",w[0][0])]
                +keys(r[0][0]))
    uq=distinct(keys(w[2][0])+keys(r[2][0]))
    fk=keys(r[3][0])
    require((len(pk),len(cols),len(uq),len(fk))==(9,75,5,3),"fixed P4 inventory drift")
    require({rel for rel,_ in pk}=={rel for rel,_,_ in cols}
            and len({(rel,col) for rel,col,_ in cols})==75,"column coverage drift")
    return pk,cols,uq,fk


NAMES=("w03_managed_auth_private.writer_admit","w03_managed_auth_private.reader_admit",
       "w03_v3_buyer_private.mainnet_raw","public.w03_v3_catalog_snapshot",
       "public.w03_v3_prepare_unsigned","public.w03_v3_order_status_snapshot")
SCHEMAS=("w03_managed_auth_private","w03_v3_buyer_private")
ROLES=("w03_v3_buyer_writer","w03_v3_status_reader")
INDEXES=("w03_v3_intents_wallet_recent_idx","w03_v3_intents_chain_recent_idx","w03_v3_status_bound_requester_idx")
POLICIES=("w03_buyer_write_read","w03_buyer_write_lock","w03_buyer_write_no_update",
          "w03_buyer_write_unsigned","w03_buyer_write_only_unsigned",
          "w03_status_read","w03_status_lock","w03_status_no_update")
EXPECTED={"readonly":True,"plain_rls_relations":9,"columns_compatible":75,
          "primary_keys":9,"unique_keys":5,"projection_fks":3,
          "intent_shape_safe":True,"intent_id_default_safe":True,"intent_no_rewrite_trigger":True,
          "installer_role_model":True,"installer_native_usage":True,
          "installer_native_select_columns":6,"installer_native_lock_columns":2,
          "installer_database_create":True,"installer_app_schema_create":True,
          "app_rel_owner_paths":7,"app_select_grantable":69,
          "app_schemas_usage_grantable":True,"intent_insert_grantable":True,
          "collision_free":True}


def assess(review):
    require(isinstance(review,dict) and set(review)==set(EXPECTED),"incomplete fixed-scope review")
    require(all(type(review[k]) is type(v) for k,v in EXPECTED.items()),"invalid review value type")
    if review!=EXPECTED:
        return "HOLD"
    return "CATALOG_PREREQUISITES_MATCH_REVIEW_ONLY"


def q(s):
    return "'"+s.replace("'","''")+"'"


def listing(items):
    return ",".join(q(s) for s in items)


def values(rows):
    def item(x):
        return "ARRAY["+listing(x)+"]::text[]" if isinstance(x,tuple) else q(x)
    return ",\n".join("("+",".join(item(x) for x in row)+")" for row in rows)


def render():
    pk,cols,uq,fk=source_requirements()
    return f"""-- Fixed-source P4 read-only catalog review; not an installer.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='20s';
SET LOCAL transaction_timeout='90s';
WITH pk(rel,keys) AS (VALUES {values(pk)}),
cols(rel,col,typ) AS (VALUES {values(cols)}),
uq(rel,keys) AS (VALUES {values(uq)}),
fk(rel,keys,refkeys) AS (VALUES {values(fk)}),
names(name) AS (VALUES {values([(n,) for n in NAMES])})
SELECT jsonb_build_object(
 'readonly',current_setting('transaction_read_only')='on',
 'plain_rls_relations',(SELECT count(*) FROM pk e JOIN pg_class c ON c.oid=to_regclass(e.rel) WHERE c.relkind='r' AND c.relrowsecurity AND NOT c.relhassubclass),
 'columns_compatible',(SELECT count(*) FROM cols e JOIN pg_attribute a ON a.attrelid=to_regclass(e.rel) AND a.attname=e.col AND a.attnum>0 AND NOT a.attisdropped JOIN pg_type t ON t.oid=a.atttypid WHERE (a.atttypid::regtype::text=e.typ OR (e.typ='label' AND (a.atttypid::regtype::text IN ('text','character varying') OR t.typtype='e')) OR (e.typ='address' AND a.atttypid::regtype::text IN ('text','character varying')))),
 'primary_keys',(SELECT count(*) FROM pk e WHERE EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass(e.rel) AND c.contype='p' AND c.convalidated AND NOT c.condeferrable AND (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.n)=e.keys)),
 'unique_keys',(SELECT count(*) FROM uq e WHERE EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass(e.rel) AND c.contype='u' AND c.convalidated AND NOT c.condeferrable AND (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.n)=e.keys)),
 'projection_fks',(SELECT count(*) FROM fk e WHERE EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conrelid=to_regclass(e.rel) AND c.confrelid=to_regclass('public.marketplace_v3_mainnet_orders') AND c.contype='f' AND c.convalidated AND NOT c.condeferrable AND (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.n)=e.keys AND (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(n,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.n)=e.refkeys)),
 'intent_shape_safe',to_regclass('public.marketplace_v3_mainnet_purchase_intents') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=to_regclass('public.marketplace_v3_mainnet_purchase_intents') AND a.attnum>0 AND NOT a.attisdropped AND (a.attname NOT IN ('id','network_global_id','catalog_product_id','requester_id','marketplace_raw','chain_product_id','buyer_wallet_raw','price_nano','reserve_nano','payment_query_id','deadline_seconds','state','bound_order_id','created_at','observed_at','v4_signed_payload') OR (a.attname IN ('bound_order_id','observed_at','v4_signed_payload') AND (a.attnotnull OR a.atthasdef OR a.attgenerated<>'')))),
 'intent_id_default_safe',EXISTS(SELECT 1 FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=to_regclass('public.marketplace_v3_mainnet_purchase_intents') AND a.attname='id' AND pg_get_expr(d.adbin,d.adrelid)='gen_random_uuid()'),
 'intent_no_rewrite_trigger',NOT EXISTS(SELECT 1 FROM pg_rewrite WHERE ev_class=to_regclass('public.marketplace_v3_mainnet_purchase_intents')) AND NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass('public.marketplace_v3_mainnet_purchase_intents') AND NOT tgisinternal AND tgenabled<>'D'),
 'installer_role_model',EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND NOT rolsuper AND rolcreaterole AND rolbypassrls) AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999,
 'installer_native_usage',has_schema_privilege('postgres','auth','USAGE') AND NOT has_schema_privilege('postgres','auth','USAGE WITH GRANT OPTION'),
 'installer_native_select_columns',(SELECT count(*) FROM cols e JOIN pg_attribute a ON a.attrelid=to_regclass(e.rel) AND a.attname=e.col AND NOT a.attisdropped WHERE e.rel IN ('auth.users','auth.sessions') AND has_column_privilege('postgres',a.attrelid,a.attnum,'SELECT')),
 'installer_native_lock_columns',(SELECT count(*) FROM (VALUES ('auth.users'),('auth.sessions')) e(rel) JOIN pg_attribute a ON a.attrelid=to_regclass(e.rel) AND a.attname='id' AND NOT a.attisdropped WHERE has_column_privilege('postgres',a.attrelid,a.attnum,'UPDATE') AND NOT has_column_privilege('postgres',a.attrelid,a.attnum,'UPDATE WITH GRANT OPTION')),
 'installer_database_create',has_database_privilege('postgres',current_database(),'CREATE'),
 'installer_app_schema_create',has_schema_privilege('postgres','public','CREATE') AND has_schema_privilege('postgres','private','USAGE'),
 'app_rel_owner_paths',(SELECT count(*) FROM pk e JOIN pg_class c ON c.oid=to_regclass(e.rel) WHERE e.rel NOT IN ('auth.users','auth.sessions') AND pg_has_role('postgres',c.relowner,'USAGE')),
 'app_select_grantable',(SELECT count(*) FROM cols e JOIN pg_attribute a ON a.attrelid=to_regclass(e.rel) AND a.attname=e.col AND NOT a.attisdropped WHERE e.rel NOT IN ('auth.users','auth.sessions') AND has_column_privilege('postgres',a.attrelid,a.attnum,'SELECT WITH GRANT OPTION')),
 'app_schemas_usage_grantable',has_schema_privilege('postgres','public','USAGE WITH GRANT OPTION') AND has_schema_privilege('postgres','private','USAGE WITH GRANT OPTION'),
 'intent_insert_grantable',has_table_privilege('postgres','public.marketplace_v3_mainnet_purchase_intents','INSERT WITH GRANT OPTION'),
 'collision_free',NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN names e ON e.name=n.nspname||'.'||p.proname)
   AND NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ({listing(SCHEMAS)}))
   AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ({listing(ROLES)}))
   AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ({listing(INDEXES)}))
   AND NOT EXISTS(SELECT 1 FROM pg_policy p JOIN pk e ON p.polrelid=to_regclass(e.rel) WHERE p.polname IN ({listing(POLICIES)}))
) AS w03_p4_review;
ROLLBACK;
"""


def self_test():
    sql=render()
    require(sql.splitlines()[1]=="BEGIN READ ONLY;" and sql.endswith("ROLLBACK;\n"),"transaction boundary")
    require(all(n in sql for n in NAMES+SCHEMAS+ROLES+INDEXES+POLICIES),"collision coverage")
    require(assess(EXPECTED)=="CATALOG_PREREQUISITES_MATCH_REVIEW_ONLY","positive fixture")
    for k,v in EXPECTED.items():
        require(assess({**EXPECTED,k:(not v if type(v) is bool else v-1)})=="HOLD","negative fixture")
    for bad in ({}, {**EXPECTED,"extra":True}, {**EXPECTED,"readonly":1}, {**EXPECTED,"primary_keys":"9"}):
        try:
            assess(bad)
        except ValueError:
            continue
        raise ValueError("malformed review accepted")
    print("PASS fixed P4 source catalog scope and fail-closed review classifier")


if __name__=="__main__":
    args=sys.argv[1:]
    if not args:
        sys.stdout.write(render())
    elif args==["--self-test"]:
        self_test()
    elif len(args)==2 and args[0] in ("--assert-compatible","--assert-collision"):
        # The caller supplies a local JSON review. Never print the document.
        review=json.loads(Path(args[1]).read_text())
        decision=assess(review)
        if args[0]=="--assert-compatible":
            require(decision=="CATALOG_PREREQUISITES_MATCH_REVIEW_ONLY","P4 catalog preflight HOLD")
            print("PASS P4 read-only source-derived catalog prerequisites")
        else:
            require(decision=="HOLD" and review=={**EXPECTED,"collision_free":False},
                    "P4 post-install collision or unrelated drift not as expected")
            print("PASS P4 initial preflight refuses already installed names")
    else:
        raise SystemExit("source-only renderer or local review check; no connection options")
