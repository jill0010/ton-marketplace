#!/usr/bin/env python3
"""Catalog-to-quarantined-structure compiler, offline only; never an installer.

The real source snapshot is operator-private. The public test uses a fabricated
source-derived miniature. Raw privileges, policies, triggers and functions are
evidence only and are not replayed, even when their text is safe to disclose.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

BLOCKED = "BLOCKED_HOSTED_AUTHORIZATION_AND_UPGRADE_REQUIRED"
TABLES = frozenset(("products","ton_proof_challenges","premium_orders","premium_payments",
                    "premium_pricing","premium_order_logs","premium_delivery_logs"))
SCHEMA = "w03_forward_baseline"
IDENT = re.compile(r"[a-z_][a-z_0-9]{0,62}")
HEX = re.compile(r"[0-9a-f]{32}")
KINDS = {"default","constraint","index","policy_using","policy_check","trigger"}
STATUSES = {"safe","redacted","withheld","absent"}
# Explicit structural constants; never generic quoted strings or secret values.
LITERALS = frozenset((
    "","{}","[]","GRAM","TON","USDT","USDT_TRC20","USDT_ETH","USDT_TON","USDT_POL",
    "USDT_BSC","USDT_TRX","USDC_ETH","USDC_Base","USDC_POL","USDT_BEP20","USDT_ERC20",
    "listed","sold","delisted","hidden","archived","draft","active","inactive","cancelled",
    "canceled","completed","delivered","pending","paid","processing","payment_submitted",
    "payment_detected","exception","refund_requested","refund_pending","detected","unconfirmed",
    "delivery_failed","delivery_confirmed","failed","expired","refunded","awaiting_payment",
    "payment_confirmed","delivery_pending","manual_review","unverified","verified","confirmed",
    "rejected","manual","escrow","fixed","fixed_price","auction","username","phone_number","gift",
    "channel","supergroup","premium","month","quarter","half-year","year","object","array",
))
TOKEN = re.compile(r"'(?:[^']*)'|::|>=|<=|<>|!=|[(),\[\]=<>]|[A-Za-z_][A-Za-z_0-9]*|[0-9]+")
WORDS = {"AND","OR","IS","NOT","NULL","ANY","ALL","ARRAY","TEXT","NUMERIC","TRUE","FALSE"}

def need(ok, message):
    if not ok: raise ValueError(message)

def pairs(items):
    d={}
    for k,v in items:
        need(k not in d,"duplicate JSON key")
        d[k]=v
    return d

def load(path):
    return json.loads(Path(path).read_text(),object_pairs_hook=pairs)

def md5(s): return hashlib.md5(s.encode()).hexdigest()
def ident(s):
    need(isinstance(s,str) and IDENT.fullmatch(s),"unsafe identifier")
    return '"'+s+'"'

def shape(snapshot):
    need(isinstance(snapshot,dict) and set(snapshot)=={"format","relations","definitions","predicate"}
        and type(snapshot["format"]) is int and snapshot["format"]==1,"bad envelope")
    rel=snapshot["relations"]; rows=snapshot["definitions"]; p=snapshot["predicate"]
    need(isinstance(rel,dict) and set(rel)==TABLES and isinstance(rows,list) and isinstance(p,list),"incomplete fixed scope")
    for v in rel.values():
        need(set(v)=={"kind","rls","force_rls"} and v["kind"]=="r" and v["rls"] is True
             and type(v["force_rls"]) is bool,"unsupported relation or disabled RLS")
    seen=set()
    for x in rows:
        need(isinstance(x,dict) and set(x)=={"relation","kind","name","meta","status","digest","definition"},"bad record")
        need(x["relation"] in TABLES and x["kind"] in KINDS and x["status"] in STATUSES
             and isinstance(x["meta"],dict) and isinstance(x["name"],str),"bad record scope")
        key=(x["relation"],x["kind"],x["name"])
        need(key not in seen,"duplicate catalog record");seen.add(key)
        status=x["status"];d=x["definition"];h=x["digest"]
        if status=="absent": need(d is None and h is None and x["kind"] in {"default","policy_using","policy_check"},"bad absent record")
        else:
            need(isinstance(h,str) and HEX.fullmatch(h),"bad digest")
            if status=="safe":
                need(isinstance(d,str) and h==md5(d) and len(d)<=8000,"safe definition digest mismatch")
            elif status=="redacted":
                need(isinstance(d,str) and "00000000-0000-4000-8000-000000000000" in d
                     and not re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}",d.replace("00000000-0000-4000-8000-000000000000",""),re.I),"invalid redaction")
            else: need(d is None,"withheld expression leaked")
    need(len(p)==1 and p[0].get("name")=="is_premium_admin"
         and set(p[0])=={"name","args","returns","security_definer","volatility","language","empty_search_path","source_class","source_digest","access"}
         and p[0]["args"]=="" and p[0]["returns"]=="boolean"
         and p[0]["source_class"] in {"auth_uid_equals_redacted_uuid","delegates_legacy_root_access_review_required","withheld"}
         and HEX.fullmatch(p[0]["source_digest"])
         and set(p[0]["access"])=={"anon","authenticated","service_role"}
         and all(type(v) is bool for v in p[0]["access"].values()),"invalid predicate evidence")
    return snapshot

def pgtype(s):
    if s in {"uuid","text","bigint","boolean","numeric","jsonb","timestamp with time zone"}: return s
    m=re.fullmatch(r"numeric\(([1-9][0-9]?),([0-9]{1,2})\)",s)
    need(m and int(m[2])<=int(m[1]),"unsupported type")
    return s

def default(d):
    if d is None: return ""
    if d in {"now()","gen_random_uuid()","true","false","0","1"}: return " DEFAULT "+d
    m=re.fullmatch(r"'([^']*)'::(text|jsonb)",d)
    need(m and m[1] in LITERALS and (m[2]!="jsonb" or m[1] in {"{}","[]"}),"unsupported default")
    return " DEFAULT "+d

def predicate(d,cols):
    """No arbitrary expression/functions/subqueries/comments; match tokens only."""
    cursor=0; stack=[]; tokens=[]
    while cursor<len(d):
        if d[cursor].isspace(): cursor+=1;continue
        m=TOKEN.match(d,cursor);need(m,"unsupported check/index token");t=m[0];cursor=m.end()
        if t.startswith("'"): need(t[1:-1] in LITERALS,"unknown structural literal")
        elif t.isdigit(): need(int(t)<=1000,"unsupported numeric literal")
        elif t[0].isalpha() or t[0]=="_": need(t in cols or t.upper() in WORDS,"unknown predicate identifier")
        if t in ("(","["): stack.append(t)
        elif t in (")","]"):
            need(stack and stack.pop()=={")":"(","]":"["}[t],"unbalanced predicate")
        if t=="(" and tokens and (tokens[-1][0].isalpha() or tokens[-1][0]=="_"):
            need(tokens[-1].upper() in {"ANY","ALL","AND","OR","NOT"},"function invocation forbidden")
        tokens.append(t)
    need(tokens and not stack,"incomplete predicate")
    return d

def collist(s,cols,ordered=False):
    result=[]
    for v in s.split(","):
        fields=v.strip().split()
        need(len(fields)==1 or (ordered and len(fields)==2 and fields[1] in {"ASC","DESC"}),"unsupported key column")
        need(fields[0] in cols and fields[0] not in [x[0] for x in result],"unknown/duplicate key column")
        result.append(fields)
    need(result,"empty key")
    return ", ".join(ident(x[0])+(" "+x[1] if len(x)>1 else "") for x in result)

def constraint(x,cols,allcols):
    d=x["definition"];m=x["meta"]
    need(x["status"]=="safe" and m.get("validated") is True
         and m.get("deferrable") is False and m.get("deferred") is False,"unreviewed constraint")
    kind=m.get("type")
    k=re.fullmatch(r"(PRIMARY KEY|UNIQUE) \(([^()]*)\)",d)
    if k:
        need(kind==("p" if k[1]=="PRIMARY KEY" else "u"),"constraint type drift")
        return k[1]+" ("+collist(k[2],cols)+")"
    k=re.fullmatch(r"FOREIGN KEY \(([^()]*)\) REFERENCES (?:(public|auth)\.)?([a-z_][a-z_0-9]*)\(([^()]*)\)( ON DELETE (?:RESTRICT|CASCADE|SET NULL|NO ACTION))?",d)
    if k:
        need(kind=="f","foreign key type drift")
        target=k[3]
        if k[2]=="auth":
            need(target=="users" and k[4]=="id","unsupported native Auth dependency");dest="auth.users";tc={"id"}
        else:
            need(target in allcols,"unreviewed external dependency");dest=ident(SCHEMA)+"."+ident(target);tc=allcols[target]
        return "FOREIGN KEY ("+collist(k[1],cols)+") REFERENCES "+dest+" ("+collist(k[4],tc)+")"+(k[5] or "")
    k=re.fullmatch(r"CHECK \((.*)\)",d,re.S)
    need(k and kind=="c","unsupported constraint grammar")
    return "CHECK ("+predicate(k[1],cols)+")"

def index(x,cols):
    m=x["meta"]
    need(x["status"]=="safe" and m.get("valid") is True and m.get("ready") is True,"invalid or unreviewed index")
    k=re.fullmatch(r"CREATE (UNIQUE )?INDEX ([a-z_][a-z_0-9]*) ON public\.([a-z_][a-z_0-9]*) USING btree \(([^()]*)\)(?: WHERE (.*))?",x["definition"],re.S)
    need(k and k[2]==x["name"] and k[3]==x["relation"] and bool(k[1]) is m.get("unique"),"unsupported index grammar")
    out="CREATE "+(k[1] or "")+"INDEX "+ident(k[2])+" ON "+ident(SCHEMA)+"."+ident(k[3])+" ("+collist(k[4],cols,True)+")"
    if k[5]: out+=" WHERE "+predicate(k[5],cols)
    return out+";"

def render(snapshot):
    shape(snapshot)
    rows=snapshot["definitions"]
    columns={t:[] for t in TABLES}
    for x in rows:
        if x["kind"]=="default":
            m=x["meta"];need(set(m)=={"ordinal","type","not_null","identity","generated"}
                            and type(m["ordinal"]) is int and m["ordinal"]>0 and type(m["not_null"]) is bool
                            and m["identity"]==m["generated"]=="","unsupported column")
            need(x["status"] in {"safe","absent"},"withheld or redacted default")
            columns[x["relation"]].append(x)
    names={t:{x["name"] for x in v} for t,v in columns.items()}
    out=["-- PRIVATE REVIEW / OFFLINE ROLLBACK-ONLY PROOF; NOT A MIGRATION",
         "-- Policies, grants, functions, triggers and business rows are NOT applied.",
         "BEGIN;","SET LOCAL search_path = pg_catalog;",
         "DO $$ BEGIN IF current_database() <> 'postgres' OR current_setting('w03.forward_lab',true) IS DISTINCT FROM 'isolated-rollback-proof' OR to_regnamespace('w03_forward_baseline') IS NOT NULL OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND NOT rolsuper) OR to_regclass('auth.users') IS NULL THEN RAISE EXCEPTION 'W03_FORWARD_ISOLATION_REQUIRED'; END IF; END $$;",
         f"CREATE SCHEMA {ident(SCHEMA)};",
         f"REVOKE ALL ON SCHEMA {ident(SCHEMA)} FROM PUBLIC, anon, authenticated, service_role;"]
    for t in sorted(TABLES):
        v=sorted(columns[t],key=lambda x:x["meta"]["ordinal"])
        need(v and len({x["meta"]["ordinal"] for x in v})==len(v),"missing or duplicate column ordinal")
        fields=[ident(x["name"])+" "+pgtype(x["meta"]["type"])+default(x["definition"])
                +(" NOT NULL" if x["meta"]["not_null"] else "") for x in v]
        dest=ident(SCHEMA)+"."+ident(t)
        out.append("CREATE TABLE "+dest+" (\n  "+",\n  ".join(fields)+"\n);")
        out.extend([f"ALTER TABLE {dest} ENABLE ROW LEVEL SECURITY;",f"ALTER TABLE {dest} FORCE ROW LEVEL SECURITY;",
                    f"REVOKE ALL ON TABLE {dest} FROM PUBLIC, anon, authenticated, service_role;"])
    constraints=[x for x in rows if x["kind"]=="constraint"]
    for t in TABLES:
        need(sum(x["relation"]==t and x["meta"].get("type")=="p" for x in constraints)==1,"missing primary key")
    for x in sorted(constraints,key=lambda x:(x["meta"].get("type")=="f",x["relation"],x["name"])):
        out.append("ALTER TABLE "+ident(SCHEMA)+"."+ident(x["relation"])+" ADD CONSTRAINT "+ident(x["name"])+" "+constraint(x,names[x["relation"]],names)+";")
    owned={(x["relation"],x["name"]) for x in constraints if x["meta"]["type"] in {"p","u"}}
    observed=set()
    for x in rows:
        if x["kind"]!="index":continue
        statement=index(x,names[x["relation"]])
        if x["meta"].get("constraint_owned"):
            key=(x["relation"],x["name"]);need(key in owned and x["meta"]["unique"],"unexpected owned index")
            key_constraint=next(c for c in constraints if (c["relation"],c["name"])==key)
            k=re.fullmatch(r"(?:PRIMARY KEY|UNIQUE) \(([^()]*)\)",key_constraint["definition"])
            ix=re.fullmatch(r"CREATE UNIQUE INDEX [a-z_][a-z_0-9]* ON public\.[a-z_][a-z_0-9]* USING btree \(([^()]*)\)",x["definition"])
            need(k and ix and k[1]==ix[1] and x["meta"]["primary"]==(key_constraint["meta"]["type"]=="p"),"owned index differs")
            observed.add(key)
        else:out.append(statement)
    need(observed==owned,"missing owned index evidence")
    out.append("DO $$ BEGIN IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w03_forward_baseline' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity)<>7 OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='w03_forward_baseline' AND c.relkind='r' AND (has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_any_column_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) THEN RAISE EXCEPTION 'W03_FORWARD_QUARANTINE_FAILED'; END IF; END $$;")
    out.append("ROLLBACK;")
    return "\n".join(out)+"\n"

def review(snapshot):
    shape(snapshot)
    counts={s:sum(x["status"]==s for x in snapshot["definitions"]) for s in sorted(STATUSES)}
    return {"decision":BLOCKED,"relations":len(snapshot["relations"]),"definition_counts":counts,
            "policy_trigger_function_replay":"blocked","predicate_class":snapshot["predicate"][0]["source_class"],
            "limitations":["current physical structure, not historical initial DDL","no data or configuration",
                           "no full role-membership or function-body reproduction","quarantined rollback-only proof"]}
def main():
    args=sys.argv[1:]
    need(len(args)==2 and args[0] in {"review","render"},"use review/render <private catalog JSON>; offline only")
    s=load(args[1])
    print(json.dumps(review(s),sort_keys=True) if args[0]=="review" else render(s),end="\n" if args[0]=="review" else "")
if __name__=="__main__": main()
