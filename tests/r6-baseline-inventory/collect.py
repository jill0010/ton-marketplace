"""R6.1 read-only evidence collection in the existing disposable assembled lab.

No function invocation except PostgreSQL catalog/introspection functions. Never
run against a real database. Lexical candidates are not a resolved call graph.
"""
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

ROLES=("anon","authenticated","service_role","v4_offchain_candidate_operator")
SCOPES=("src/","supabase/functions/","supabase/operations/","supabase/migrations/",
        "functions/","scripts/","contracts/marketplace/scripts/",".github/workflows/")
SUFFIXES={".ts",".tsx",".mts",".js",".mjs",".cjs",".sql",".py",".sh",".yml",".yaml",".ps1"}
def collect(psql,lab,root):
    if lab!="r5_channel_workspace_lab" or psql(lab,"select current_database()||':'||current_user;")!=lab+":r5_lab":
        raise AssertionError("R6 inventory requires disposable assembled lab")
    manifest=json.loads((Path(__file__).parent/"original-dependencies.json").read_text())
    original=manifest["original"]
    assert len(original)==27 and len({x["signature"] for x in original})==27
    assert Counter(x["disposition"] for x in original)=={"legacy_closed":5,"candidate_accepted":10,"r6_open":12}
    # No row data or environment variables. All introspection is read-only.
    catalog=json.loads(psql(lab,"""begin read only;
      set local search_path=pg_catalog;
      select coalesce(jsonb_agg(jsonb_build_object(
       'oid',p.oid::bigint,'signature',format('%I.%I(%s)',n.nspname,p.proname,oidvectortypes(p.proargtypes)),
       'name',p.proname,'schema',n.nspname,'owner',pg_get_userbyid(p.proowner),
       'definer',p.prosecdef,'config',p.proconfig,'language',l.lanname,
       'definition_md5',md5(pg_get_functiondef(p.oid)),'body',p.prosrc,
       'effective', (select jsonb_object_agg(r.rolname,
         jsonb_build_object('execute',has_function_privilege(r.oid,p.oid,'EXECUTE'),
          'schema_usage',has_schema_privilege(r.oid,n.oid,'USAGE')))
         from pg_roles r where r.rolname in ('anon','authenticated','service_role','v4_offchain_candidate_operator')),
       'acl',(select coalesce(jsonb_agg(jsonb_build_object('grantee',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,'grantor',pg_get_userbyid(a.grantor),'grantable',a.is_grantable) order by a.grantee,a.grantor),'[]'::jsonb)
         from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.privilege_type='EXECUTE')
      ) order by n.nspname,p.proname,oidvectortypes(p.proargtypes)), '[]'::jsonb)
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
      where p.prokind in ('f','p') and (n.nspname in ('public','private','auth') or n.nspname like 'v4\\_%' escape '\\');
      rollback;"""))
    by_sig={x["signature"]:x for x in catalog}
    assert len(by_sig)==len(catalog) and catalog
    by_oid={x["oid"]:x for x in catalog}
    assert len(by_oid)==len(catalog),"duplicate catalog OID"
    assert all(set(x["effective"])==set(ROLES) for x in catalog)
    # regprocedure output and oidvectortypes can format identical argument
    # types differently (notably spaces following commas). Resolve the exact
    # original signature in PostgreSQL, not by string comparison or name only.
    def literal(value):
        return "'"+value.replace("'","''")+"'"
    originals_sql=",".join("("+literal(e["signature"])+")" for e in original)
    resolved=json.loads(psql(lab,"""begin read only;
      set local search_path=pg_catalog;
      select jsonb_object_agg(v.signature,to_regprocedure(v.signature)::oid::bigint)
      from (values """+originals_sql+""") v(signature);
      rollback;"""))
    assert set(resolved)=={e["signature"] for e in original},"original signature resolution incomplete"
    assert all(oid is not None and oid in by_oid for oid in resolved.values()),"unresolved original signatures: "+str(sorted(sig for sig,oid in resolved.items() if oid is None or oid not in by_oid))
    assert len(set(resolved.values()))==27,"original signatures resolve to duplicate OIDs"
    # Confirm both PostgreSQL renderings resolve to the SAME OID. Also
    # deliberately compare the compact original and spaced catalog spellings.
    rendered_sql=",".join("("+literal(sig)+","+literal(by_oid[oid]["signature"])+","+str(oid)+")" for sig,oid in resolved.items())
    matched=psql(lab,"""begin read only;
      set local search_path=pg_catalog;
      select count(*) from (values """+rendered_sql+""") v(original,rendered,expected_oid)
      where to_regprocedure(v.original)::oid::bigint=v.expected_oid
        and to_regprocedure(v.rendered)::oid::bigint=v.expected_oid;
      rollback;""")
    assert matched=="27","exact original/catalog OID roundtrip failed"
    print("PASS R6.1 exact 27 original/catalog signature OID roundtrips",flush=True)
    # Name-based lexical matching intentionally includes comments, overloads,
    # dynamically assembled SQL and possible false positives. Never execute.
    names=defaultdict(list)
    for row in catalog:names[row["name"].lower()].append(row["signature"])
    name_re=re.compile(r"(?<![\w$])("+"|".join(re.escape(n) for n in sorted(names,key=lambda n:(-len(n),n)))+r")\s*\(",re.I)
    edges={}
    for row in catalog:
        edges[row["signature"]]=sorted({callee for match in name_re.finditer(row["body"]) for callee in names.get(match.group(1).lower(),[]) if callee!=row["signature"]})
    legacy=re.compile(r"\b(v4_telegram_identities|v4_telegram_login_challenges|eligibility_session_exists)\b",re.I)
    direct_final=sorted(x["signature"] for x in catalog if not x["definer"] and x["effective"]["service_role"]["execute"] and legacy.search(x["body"]))
    original_set={by_oid[oid]["signature"] for oid in resolved.values()}
    assert len(original_set)==27
    for e in original:
        row=by_oid[resolved[e["signature"]]]
        service=row["effective"]["service_role"]["execute"]
        if e["disposition"]=="legacy_closed":
            assert not service,"legacy OAuth execute reopened: "+e["signature"]
        if e["disposition"]=="candidate_accepted":
            assert service and not legacy.search(row["body"]),"accepted direct candidate drift: "+e["signature"]
        safe={k:v for k,v in row.items() if k!="body"}
        print("R6_ORIGINAL "+json.dumps({**e,"final":safe,"legacy_text":bool(legacy.search(row["body"]))},sort_keys=True,separators=(",",":")),flush=True)
    roots=set(original_set)
    roots.update(x["signature"] for x in catalog if x["name"] in manifest["additional_review_roots"] or x["schema"]+"."+x["name"] in manifest["indirect_candidates"])
    # Find reverse callers to fixed point; then report outgoing edges from
    # that set. Exact overload resolution is a separate R6.2 review step.
    reverse=set(roots)
    while True:
        new=reverse|{caller for caller,callees in edges.items() if reverse.intersection(callees)}
        if new==reverse:break
        reverse=new
    for sig in sorted(reverse-original_set):
        row=by_sig[sig]
        safe={k:v for k,v in row.items() if k!="body"}
        print("R6_RELATED "+json.dumps({"final":safe,"legacy_text":bool(legacy.search(row["body"]))},sort_keys=True,separators=(",",":")),flush=True)
    for caller in sorted(reverse):
        if edges[caller]:
            print("R6_SQL_EDGES "+json.dumps({"caller":caller,"lexical_callees":edges[caller]},separators=(",",":")),flush=True)
    # Separate profile installation was deliberately rolled back in R5.
    # A missing root is an explicit integration gap rather than a false pass.
    missing=sorted(set(manifest["additional_review_roots"])-{x["name"] for x in catalog})
    identity=json.loads(psql(lab,"""begin read only;
      select jsonb_agg(jsonb_build_object('table',t,'table_privilege',has_table_privilege('service_role',t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'),'column_privilege',has_any_column_privilege('service_role',t,'SELECT,INSERT,UPDATE,REFERENCES')) order by t)
      from unnest(array['public.v4_telegram_identities','public.v4_telegram_login_challenges']) t;
      rollback;"""))
    assert len(identity)==2 and not any(x["table_privilege"] or x["column_privilege"] for x in identity),"identity ACL reopened"
    triggers=json.loads(psql(lab,"""begin read only;
      set local search_path=pg_catalog;
      select coalesce(jsonb_agg(jsonb_build_object('table',t.tgrelid::regclass::text,'trigger',t.tgname,'enabled',t.tgenabled,'function',t.tgfoid::regprocedure::text) order by t.tgrelid::regclass::text,t.tgname),'[]'::jsonb)
      from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=p.pronamespace
      where not t.tgisinternal and (n.nspname in ('public','private','auth') or n.nspname like 'v4\\_%' escape '\\');
      rollback;"""))
    print("R6_CATALOG_SUMMARY "+json.dumps({"catalog_count":len(catalog),"original_count":27,"final_legacy_invoker_text":direct_final,"new_legacy_text_outside_original":sorted(set(direct_final)-original_set),"related_caller_count":len(reverse),"missing_review_roots":missing,"identity_acl":identity,"trigger_count":len(triggers),"lexical_only":True},sort_keys=True,separators=(",",":")),flush=True)
    for tr in triggers:print("R6_TRIGGER "+json.dumps(tr,separators=(",",":")),flush=True)
    # Scan tracked source paths, not generated build outputs or arbitrary files.
    # Only names/line numbers and call categories are logged; never source lines,
    # tokens, keys, request data, account values or environment contents.
    root=Path(root).resolve()
    tracked=subprocess.run(["git","ls-files","-z"],cwd=root,capture_output=True,check=True,timeout=30).stdout.decode().split("\0")
    relevant={by_sig[s]["name"] for s in reverse}
    relevant.update(manifest["additional_review_roots"])
    token_re=re.compile(r"(?<![\w$])("+"|".join(re.escape(n) for n in sorted(relevant,key=lambda n:(-len(n),n)))+r")(?![\w$])")
    dispatch=re.compile(r"\.\s*(rpc|invoke)\s*\(")
    sql_dynamic=re.compile(r"\bEXECUTE\s+(?!FUNCTION\b|PROCEDURE\b|ON\b)",re.I)
    scanned=0
    hits=0
    dynamic=0
    for rel in sorted(tracked):
        if not rel.startswith(SCOPES) or Path(rel).suffix.lower() not in SUFFIXES or re.search(r"(?:\.test\.|_test\.|/fixtures?/|\.test\.sql$)",rel):continue
        p=root/rel
        if not p.is_file() or not p.resolve().is_relative_to(root):raise AssertionError("tracked inventory path unavailable")
        source=p.read_text(encoding="utf-8-sig")
        scanned+=1
        refs=defaultdict(list)
        for match in token_re.finditer(source):
            line=source.count("\n",0,match.start())+1
            if not refs[match.group(1)] or refs[match.group(1)][-1]!=line:refs[match.group(1)].append(line)
        calls=[]
        for match in dispatch.finditer(source):
            after=source[match.end():]
            literal=re.match(r"""\s*['"]([a-zA-Z0-9_-]+)['"]\s*(?:,|\))""",after)
            calls.append({"line":source.count("\n",0,match.start())+1,"method":match.group(1),"literal":literal.group(1) if literal else None})
        sql_sites=[source.count("\n",0,m.start())+1 for m in sql_dynamic.finditer(source)] if rel.endswith(".sql") else []
        dynamic+=sum(x["literal"] is None for x in calls)
        if refs or calls or sql_sites:
            hits+=1
            print("R6_SOURCE "+json.dumps({"path":rel,"name_refs":dict(sorted(refs.items())),"dispatch":calls,"sql_execute_candidates":sql_sites},separators=(",",":"),ensure_ascii=True),flush=True)
    assert scanned>0 and hits>0
    print("R6_SOURCE_SUMMARY "+json.dumps({"tracked_source_files_scanned":scanned,"files_with_candidates":hits,"nonliteral_rpc_invoke_sites":dynamic,"scope":SCOPES,"limitations":"lexical scan; does not prove dynamic dispatch resolution, overload selection, production ACL, or positive business behavior"},separators=(",",":")),flush=True)
    print("PASS R6.1 read-only assembled catalog and source candidate inventory; implementation and semantic dispositions remain separate",flush=True)
