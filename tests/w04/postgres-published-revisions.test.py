"""New W04 published revision slice only. Disposable local PostgreSQL fixture.
When invoked by the existing W04 CI job, reuse its synthetic P3 fixture.
The standalone mode uses a deliberately synthetic root predicate, never real Auth.
"""
import json, os, subprocess, sys, time
from pathlib import Path

reuse=sys.argv[1:]==["--existing-w04-fixture"]
if sys.argv[1:] not in ([],["--existing-w04-fixture"]):
    raise SystemExit("Unknown fixture mode")
database="w04_draft_test" if reuse else "w04_revision_test"
if (os.getenv("PGHOST"),os.getenv("PGDATABASE"),os.getenv("PGUSER")) != ("127.0.0.1",database,"postgres") or any(os.getenv(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-disposable W04 published revision fixture")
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
    return "SET ROLE w04_official_draft_caller; SET request.jwt.claims="+quote(json.dumps(claims))+";"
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
from concurrent.futures import ThreadPoolExecutor
run((ops/"w04-official-published-revisions.sql").read_text())
keys=["ton:nft:0:"+format(n,"064x") for n in (2901,2902,2903)]+["telegram:chat:-290001","telegram:chat:-290002"]
kinds=["username","phone_number","gift","channel","group"]
collections=["0:"+format(n,"064x") for n in (2911,2912,2913)]
aliases=["revision_name","88829182736","revisiongift-123","@revision_channel","@revision_group"]
klist="ARRAY["+",".join(map(quote,keys))+"]::text[]"
review="SET ROLE w04_official_review_caller;"
proof="SET ROLE w04_official_proof_caller;"
def observe(i):
    extra={"giftSlug":"revisiongift-123","giftTitle":"Revision Gift #123"} if i==2 else {}
    return run(proof+"SELECT w04_official_private.record_ownership(jsonb_build_object('scope',w04_official_private.proof_scope("+quote(keys[i])+"),'source',"+quote("ton_chain_direct" if i<3 else "telegram_creator")+",'observedAt',clock_timestamp())||"+jsonval(extra)+")")
for i,col in enumerate(collections):
    run("INSERT INTO public.telegram_nft_collection_allowlist(asset_type,network,collection_address,enabled,verified_at) VALUES("+quote(kinds[i])+",'-239',"+quote(col)+",true,clock_timestamp())")
for i in range(5):
    g={"assetKey":keys[i],"kind":kinds[i],"publicHandle":None if i<3 else aliases[i],"ownerSubject":"0:"+format(2920,"064x") if i<3 else "2920001",
       "collectionAddress":collections[i] if i<3 else None,"identifier":aliases[i] if i<2 else None,
       "ownerReviewRef":"revision_owner_"+str(i),"saleReviewRef":"revision_sale_"+str(i),"expiresAt":"2099-01-01T00:00:00Z"}
    run(review+"SELECT w04_official_private.approve_admission("+jsonval(g)+")")
    assert observe(i)=="t"
items=[{"assetKey":k,"kind":kind,"identifier":alias,"metadata":{"description":"Revision fixture","priceMode":"anchored_usdt","priceUnits":"12345678"}} for k,kind,alias in zip(keys,kinds,aliases)]
published=json.loads(run(root()+"SELECT w04_official_private.upload_and_publish_batch("+jsonval(items)+")"))
ids={r["assetKey"]:r["productId"] for r in published}
assert len(ids)==5 and all(r["version"]==3 for r in published)
def op(i,v,operation="reprice",mode="fixed_gram",units="2000000001",**extra):
    item={"assetKey":keys[i],"expectedVersion":v,"operation":operation}
    if operation=="reprice":item.update(priceMode=mode,priceUnits=units)
    item.update(extra)
    return "SELECT w04_official_private.change_published_listing("+jsonval(item)+")"
def read():
    return {r["assetKey"]:r for r in json.loads(run(root()+"SELECT w04_official_private.read_publication_batch("+klist+")"))}
def page(cursor=None,size=50):
    return json.loads(run(root()+"SELECT w04_official_private.list_admin_products("+("NULL" if cursor is None else quote(cursor))+","+str(size)+")"))
def original():
    return run("SELECT "+ "||':'||".join("(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.asset_key)::text FROM w04_official_private."+t+" t WHERE asset_key=ANY("+klist+"))" for t in ("drafts","commercial","listing_hold","official_catalog")))
original_rows=original();paid=run("SELECT jsonb_agg(to_jsonb(p))::text FROM public.paid_order p")
for role in ("anon","authenticated","service_role","w04_official_proof_caller","w04_official_review_caller"):
    for q in [op(0,3),"SELECT w04_official_private.list_admin_products(NULL,10)"]:
        run("SET ROLE "+role+";"+q,False)
run(root("aal1")+op(0,3),False)
run(root("aal1")+"SELECT w04_official_private.list_admin_products(NULL,10)",False)
run(root()+"SELECT * FROM w04_official_private.listing_revision",False)
req(run("SELECT count(*) FROM w04_official_private.listing_revision")=="0","new endpoints root-only; no direct revision table access")
for bad in [op(0,3,units="0"),op(0,3,mode="anchored_usdt",units="1000000000000001"),op(0,3,actor=actor),op(0,3,operation="relist"),op(0,3,operation="renew"),op(0,3,operation="delist",priceUnits="1")]:
    run(root()+bad,False)
req(run("SELECT count(*) FROM w04_official_private.listing_revision")=="0","invalid price, forged actor and unsupported actions never write")
for i in range(5):
    ack=json.loads(run(root()+op(i,3)))
    assert ack=={"assetKey":keys[i],"productId":ids[keys[i]],"version":4,"state":"listed","priceMode":"fixed_gram","priceUnits":"2000000001"}
req(all(r["productId"]==ids[k] and r["version"]==4 and r["product"]["priceUnits"]=="2000000001" and not r["product"]["checkoutEnabled"] for k,r in read().items()),"five types reprice with original product ID and current read-listings projection")
run(root()+op(0,3),False,err="W04_LISTING_CAS_CONFLICT")
ack=json.loads(run(root()+op(0,4,mode="anchored_usdt",units="15321001")))
req(ack["version"]==5 and read()[keys[0]]["product"]["priceUnits"]=="15321001" and run("SELECT string_agg(price_units::text,',' ORDER BY version) FROM w04_official_private.listing_revision WHERE asset_key="+quote(keys[0]))=="2000000001,15321001","fixed-to-anchored repricing appends exact history; old version rejects")
# Competing equal-version writes: one commit and one CAS/serialization rejection.
def competing(amount):
    try:
        return json.loads(run(root()+op(1,4,units=amount)))["version"]
    except AssertionError as e:
        if not any(s in str(e) for s in ("W04_LISTING_CAS_CONFLICT","duplicate key","serialize","lock timeout")):raise
        return None
with ThreadPoolExecutor(max_workers=2) as ex:
    outcomes=list(ex.map(competing,["4000000000","5000000000"]))
req(outcomes.count(5)==1 and outcomes.count(None)==1,"same-version concurrent writes cannot both succeed")
# Proof and reserved inventory are rechecked, even with a valid root.
run("UPDATE w04_official_private.ownership_observation SET observed_at=clock_timestamp()-interval '10 minutes' WHERE asset_key="+quote(keys[2]))
run(root()+op(2,4),False,err="W04_PUBLICATION_HOLD")
assert observe(2)=="t"
run("UPDATE w04_official_private.evidence SET inventory_state='sold' WHERE asset_key="+quote(keys[3]))
run(root()+op(3,4),False,err="W04_PUBLICATION_HOLD")
run("UPDATE w04_official_private.evidence SET inventory_state='reserved' WHERE asset_key="+quote(keys[3]))
req(read()[keys[2]]["version"]==4 and read()[keys[3]]["version"]==4,"stale proof or sold stock blocks new revision")
# Delist must succeed even on a revoked grant; refreshing a valid proof never
# reverses deliberate delisting. No restore/relist without a later new grant path.
grant=run("SELECT grant_id::text FROM w04_official_private.approved_sale_right WHERE asset_key="+quote(keys[4]))
run(review+"SELECT w04_official_private.revoke_admission("+quote(keys[4])+","+quote(grant)+",'revision_test_revoked')")
for i in [0,4]:
    v=5 if i==0 else 4
    ack=json.loads(run(root()+op(i,v,operation="delist")))
    assert ack["productId"]==ids[keys[i]] and ack["version"]==v+1 and ack["state"]=="delisted"
    run(root()+op(i,v+1),False,err="W04_LISTING_CAS_CONFLICT")
assert observe(0)=="t"
req(read()[keys[0]]["state"]=="unavailable" and read()[keys[4]]["state"]=="unavailable" and run("SELECT w04_official_private.publication_ready("+quote(keys[0])+")")=="f","delist remains unavailable after fresh proof; revoked right cannot be overridden")
# A commercial draft is visible but unreserved and not purchasable. Create it
# through the existing private primitive as the isolated fixture owner, not
# by granting the old primitive to a caller (the #90 wrapper is not required).
draftkey="telegram:chat:-290003"
draftgrant={"assetKey":draftkey,"kind":"group","publicHandle":"@revision_draft","ownerSubject":"2920001",
 "collectionAddress":None,"identifier":None,"ownerReviewRef":"revision_draft_owner","saleReviewRef":"revision_draft_sale","expiresAt":"2099-01-01T00:00:00Z"}
run(review+"SELECT w04_official_private.approve_admission("+jsonval(draftgrant)+")")
run(proof+"SELECT w04_official_private.record_ownership(jsonb_build_object('scope',w04_official_private.proof_scope("+quote(draftkey)+"),'source','telegram_creator','observedAt',clock_timestamp()))")
draftitem={"assetKey":draftkey,"expectedVersion":0,"metadata":{"name":"@revision_draft","description":"Draft only","mediaRef":None,"priceMode":"anchored_usdt","priceUnits":"1500000"}}
claims=root().split(";",1)[1]
run(claims+"SELECT w04_official_private.save_commercial_batch("+jsonval([draftitem])+")")
run(root()+"SELECT w04_official_private.list_admin_products(NULL,0)",False)
run(root()+"SELECT w04_official_private.list_admin_products('invalid',2)",False)
# Keyset traversal returns all catalogue versions, explicitly distinguishes
# delisted from stale/unavailable and excludes confidential evidence.
cursor=None;rows=[]
for _ in range(100):
    p=page(cursor,2);rows.extend(p["items"])
    cursor=p["nextCursor"]
    if cursor is None:break
assert cursor is None and len({r["assetKey"] for r in rows})==len(rows)
selected={r["assetKey"]:r for r in rows if r["assetKey"] in keys}
draftrow=next(r for r in rows if r["assetKey"]==draftkey)
req(draftrow["state"]=="draft" and draftrow["productId"] is None and draftrow["version"]==1 and draftrow["priceUnits"]=="1500000" and run("SELECT count(*) FROM w04_official_private.listing_hold WHERE asset_key="+quote(draftkey))=="0","management list includes editable unreserved drafts without granting legacy write RPC")
req(len(selected)==5 and selected[keys[0]]["state"]=="delisted" and selected[keys[4]]["state"]=="delisted" and selected[keys[2]]["productMetadata"]=={"telegram_url":"https://t.me/nft/revisiongift-123"} and all("grantId" not in r and "ownerSubject" not in r and r["checkoutEnabled"] is False for r in rows),"management list keyset pagination returns current product revisions and safe metadata")
req(original()==original_rows and run("SELECT jsonb_agg(to_jsonb(p))::text FROM public.paid_order p")==paid and run("SELECT count(*) FROM w04_official_private.evidence WHERE asset_key=ANY("+klist+") AND inventory_state='reserved'")=="5","initial catalogue/price, holds, drafts, commercial rows, paid snapshots byte-preserved; stock reserved")
