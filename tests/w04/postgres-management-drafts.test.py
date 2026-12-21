"""New W04 draft/publish slice only. Disposable local PostgreSQL fixture.
When invoked by the existing W04 CI job, reuse its synthetic P3 fixture.
The standalone mode uses a deliberately synthetic root predicate, never real Auth.
"""
import json, os, subprocess, sys, time
from pathlib import Path

reuse=sys.argv[1:]==["--existing-w04-fixture"]
if sys.argv[1:] not in ([],["--existing-w04-fixture"]):
    raise SystemExit("Unknown fixture mode")
database="w04_draft_test" if reuse else "w04_management_test"
if (os.getenv("PGHOST"),os.getenv("PGDATABASE"),os.getenv("PGUSER")) != ("127.0.0.1",database,"postgres") or any(os.getenv(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-disposable W04 management fixture")
ops=Path(__file__).resolve().parents[2]/"supabase/operations"
def run(q,ok=True,err=None):
    p=subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-c",q],env={**os.environ,"PGOPTIONS":"-c statement_timeout=10000 -c lock_timeout=5000"},text=True,capture_output=True,timeout=15)
    if (p.returncode==0)!=ok or err and err not in p.stderr:
        raise AssertionError((p.stderr or p.stdout)[:800])
    return p.stdout.strip()
def req(condition,label):
    if not condition:raise AssertionError(label)
    print("PASS",label,flush=True)
def quote(s):return "'"+s.replace("'","''")+"'"
def jsonval(o):return quote(json.dumps(o))+"::jsonb"
actor="11111111-1111-4111-8111-111111111111"
sid="22222222-2222-4222-8222-222222222222"
def root(aal="aal2"):
    claims={"sub":actor,"session_id":sid,"aal":aal,"is_anonymous":False,"role":"authenticated","exp":int(time.time())+280,"amr":[{"method":"totp","timestamp":int(time.time())}]}
    return "SET ROLE w04_official_draft_caller; SELECT set_config('request.jwt.claims',"+quote(json.dumps(claims))+",false);"
if not reuse:
    # Only the minimal source dependencies and synthetic native predicate.
    run("""CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claims',true)::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE FUNCTION public.v4_ops_legacy_root_access(boolean) RETURNS boolean LANGUAGE sql AS
    $$ SELECT auth.uid()='11111111-1111-4111-8111-111111111111'::uuid AND auth.jwt()->>'aal'='aal2'
    AND auth.jwt()->>'session_id'='22222222-2222-4222-8222-222222222222' $$;
    CREATE TABLE public.products(id integer PRIMARY KEY,nft_item_address text,status text,type text);
    CREATE TABLE public.paid_order(id integer PRIMARY KEY,snapshot jsonb);
    INSERT INTO public.paid_order VALUES(1,'{"paid":true}');
    CREATE TABLE public.v4_offchain_channels(chat_id bigint PRIMARY KEY,username text);
    CREATE SCHEMA v4_channel_admin_private;
    CREATE TABLE v4_channel_admin_private.asset_intake(id uuid PRIMARY KEY,username text,withdrawn_at timestamptz);
    CREATE TABLE v4_channel_admin_private.asset_manual_publication(intake_id uuid PRIMARY KEY);
    CREATE TABLE public.telegram_nft_collection_allowlist(asset_type text,network text,collection_address text,enabled boolean,verified_at timestamptz);
    """)
    for f in ("w04-official-draft-repository.sql","w04-official-product-admission.sql","w04-official-product-publication.sql","w04-official-product-admin-integration.sql"):
        run((ops/f).read_text())
# In CI the original synthetic fixture already holds other listings; do not change
# their contents, roles or the paid snapshot. New assets are disjoint.
run((ops/"w04-official-management-drafts.sql").read_text())
kinds=["username","phone_number","gift","channel","group"]
keys=["ton:nft:0:"+format(n,"064x") for n in (1901,1902,1903)]+["telegram:chat:-190001","telegram:chat:-190002"]
collections=["0:"+format(n,"064x") for n in (1911,1912,1913)]
aliases=["management_name","88819283746","managementgift-123","@management_channel","@management_group"]
klist="ARRAY["+','.join(map(quote,keys))+"]::text[]"
for i,col in enumerate(collections):
    run("INSERT INTO public.telegram_nft_collection_allowlist(asset_type,network,collection_address,enabled,verified_at) VALUES("+quote(kinds[i])+",'-239',"+quote(col)+",true,clock_timestamp())")
review="SET ROLE w04_official_review_caller;"
proof="SET ROLE w04_official_proof_caller;"
def observe(i):
    extra={"giftSlug":"managementgift-123","giftTitle":"Management Gift #123"} if i==2 else {}
    return run(proof+"SELECT w04_official_private.record_ownership(jsonb_build_object('scope',w04_official_private.proof_scope_for_upload("+quote(keys[i])+"),'source',"+quote("ton_chain_direct" if i<3 else "telegram_creator")+",'observedAt',clock_timestamp())||"+jsonval(extra)+")")
for i in range(5):
    obj={"assetKey":keys[i],"kind":kinds[i],"publicHandle":None if i<3 else aliases[i],"ownerSubject":"0:"+format(1920,"064x") if i<3 else "1920001",
        "collectionAddress":collections[i] if i<3 else None,"identifier":aliases[i] if i<2 else None,
        "ownerReviewRef":"management_owner_"+str(i),"saleReviewRef":"management_sale_"+str(i),"expiresAt":"2099-01-01T00:00:00Z"}
    run(review+"SELECT w04_official_private.approve_admission("+jsonval(obj)+")")
    assert observe(i)=="t"
def draft(i,v=0,**extra):
    item={"assetKey":keys[i],"kind":kinds[i],"expectedVersion":v,"identifier":aliases[i],"metadata":{"description":"Management fixture only","priceMode":"anchored_usdt","priceUnits":"12345678"}}
    item.update(extra);return item
def save(items):return "SELECT w04_official_private.save_admin_drafts("+jsonval(items)+")"
def publish(items):return "SELECT w04_official_private.publish_admin_drafts("+jsonval([{"assetKey":keys[i],"expectedVersion":v} for i,v in items])+")"
def read():return json.loads(run(root()+"SELECT w04_official_private.read_admin_drafts("+klist+")"))
def counts():
    return run("SELECT "+ "||':'||".join("(SELECT count(*)::text FROM w04_official_private."+t+" WHERE asset_key=ANY("+klist+"))" for t in ("drafts","commercial","listing_hold","official_catalog")))
old_paid=run("SELECT snapshot::text FROM public.paid_order WHERE id=1")
# Exact narrow ACL and negative paths.
for role in ("anon","authenticated","service_role","w04_official_proof_caller","w04_official_review_caller"):
    for q in (save([draft(0)]),publish([(0,1)]),"SELECT w04_official_private.read_admin_drafts("+klist+")"):
        run("SET ROLE "+role+";"+q,False)
run(root("aal1")+save([draft(0)]),False)
req(counts()=="0:0:0:0","new management RPCs reject non-admin roles and AAL1")
req(run("""SELECT NOT has_function_privilege('w04_official_draft_caller','w04_official_private.save_commercial_batch(jsonb)','EXECUTE')
 AND NOT has_function_privilege('w04_official_draft_caller','w04_official_private.change_listing_hold(jsonb,boolean)','EXECUTE')
 AND NOT has_function_privilege('w04_official_draft_caller','w04_official_private.publish_batch(jsonb)','EXECUTE')""")=="t","old private primitive ACL remains closed")
bad=draft(4);bad["metadata"]["priceUnits"]="0"
run(root()+save([draft(0),bad]),False)
run(root()+save([draft(0,identifier="another_name")]),False)
run(root()+save([draft(0,actor=actor)]),False)
req(counts()=="0:0:0:0","malformed or late invalid batch never leaves partial draft")
ack=json.loads(run(root()+save([draft(i) for i in range(5)])))
req(len(ack)==5 and all(r["state"]=="draft" and r["version"]==1 for r in ack) and counts()=="5:5:0:0","five kinds persist drafts without hold or catalogue")
r={x["assetKey"]:x for x in read()}
req(all(x["state"]=="draft" and x["productId"] is None for x in r.values()) and r[keys[2]]["metadata"]["productMetadata"]=={"telegram_url":"https://t.me/nft/managementgift-123"} and r[keys[0]]["metadata"]["name"]=="@management_name","draft readback uses trusted presentation and never leaks proof refs")
edit=draft(0,1,metadata={"description":"edited","priceMode":"fixed_gram","priceUnits":"2000000001"})
run(root()+save([edit]));run(root()+save([edit]),False)
req(next(x for x in read() if x["assetKey"]==keys[0])["metadata"]["priceUnits"]=="2000000001","draft edit CAS persists exact nano GRAM amount, stale version rejects")
# A draft does not prematurely claim inventory. Ordinary inventory conflict
# blocks the entire later publish; remove only this newly inserted test row.
run("INSERT INTO public.products(id,nft_item_address,status,type) VALUES(1901,"+quote(keys[0][8:])+",'listed','username')")
versions=[(0,2)]+[(i,1) for i in range(1,5)]
run(root()+publish(versions),False)
req(counts()=="5:5:0:0","ordinary inventory conflict rolls back whole publish batch")
run("DELETE FROM public.products WHERE id=1901")
run("UPDATE w04_official_private.ownership_observation SET observed_at=clock_timestamp()-interval '10 minutes' WHERE asset_key="+quote(keys[4]))
run(root()+publish(versions),False)
req(counts()=="5:5:0:0","stale ownership at publication rolls back all holds")
assert observe(4)=="t"
run(root()+publish([(0,1),(1,1)]),False)
req(counts()=="5:5:0:0","stale publish CAS rejects whole batch")
listed=json.loads(run(root()+publish(versions)))
bykey={x["assetKey"]:x for x in listed}
req(counts()=="5:5:5:5" and len(listed)==5 and all(x["state"]=="listed" for x in listed) and bykey[keys[0]]["version"]==4 and bykey[keys[1]]["version"]==3,"separate publish reserves and creates five immutable catalogue rows atomically")
r={x["assetKey"]:x for x in read()}
req(all(x["state"]=="published" and x["metadata"] is None and x["productId"]==bykey[k]["productId"] for k,x in r.items()),"readback returns original published identity and version")
run(root()+publish(versions),False);run(root()+save([draft(0,4)]),False)
req(counts()=="5:5:5:5" and run("SELECT snapshot::text FROM public.paid_order WHERE id=1")==old_paid,"published rows cannot be edited/replaced by draft endpoint; paid snapshot unchanged")
