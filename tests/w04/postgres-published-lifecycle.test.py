"""Forward-only lifecycle checks against the existing disposable revision fixture."""
import json, os, subprocess, sys, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

if sys.argv[1:] != ["--existing-w04-fixture"] or (os.getenv("PGHOST"),os.getenv("PGDATABASE"),os.getenv("PGUSER")) != ("127.0.0.1","w04_draft_test","postgres") or any(os.getenv(k) for k in ("PGSERVICE","PGSERVICEFILE","PGHOSTADDR")):
    raise SystemExit("Refusing non-disposable W04 lifecycle fixture")
def run(q,ok=True,err=None):
    p=subprocess.run(["psql","-X","-qAt","-v","ON_ERROR_STOP=1","-c",q],env={**os.environ,"PGOPTIONS":"-c statement_timeout=10000 -c lock_timeout=5000"},text=True,capture_output=True,timeout=15)
    if (p.returncode==0)!=ok or err and err not in p.stderr:
        raise AssertionError((p.stderr or p.stdout)[:800])
    return p.stdout.strip()
def quote(s):return "'"+s.replace("'","''")+"'"
def j(o):return quote(json.dumps(o))+"::jsonb"
def req(c,label):
    assert c,label
    print("PASS",label,flush=True)
actor="11111111-1111-4111-8111-111111111111"
sid="22222222-2222-4222-8222-222222222222"
def root(aal="aal2"):
    claims={"sub":actor,"session_id":sid,"aal":aal,"is_anonymous":False,"role":"authenticated","exp":int(time.time())+280,"amr":[{"method":"totp","timestamp":int(time.time())}]}
    return "SET ROLE w04_official_draft_caller; SET request.jwt.claims="+quote(json.dumps(claims))+";"
review="SET ROLE w04_official_review_caller;"
proof="SET ROLE w04_official_proof_caller;"
ops=Path(__file__).resolve().parents[2]/"supabase/operations"
run((ops/"w04-official-published-lifecycle.sql").read_text())
run((ops/"w04-official-published-proof-routing.sql").read_text())
keys=["ton:nft:0:"+format(n,"064x") for n in (2901,2902,2903)]+["telegram:chat:-290001","telegram:chat:-290002"]
klist="ARRAY["+",".join(map(quote,keys))+"]::text[]"
def status(i):
    return json.loads(run(root()+"SELECT w04_official_private.list_admin_products(NULL,50)"))["items"]
def read(i):
    return next(r for r in status(i) if r["assetKey"]==keys[i])
def change(i,v,operation,**extra):
    return "SELECT w04_official_private.change_published_listing("+j({"assetKey":keys[i],"expectedVersion":v,"operation":operation,**extra})+")"
def approval(i,v,tag,**extra):
    return "SELECT w04_official_private.approve_published_sale_right("+j({"assetKey":keys[i],"expectedVersion":v,"ownerReviewRef":"renew_owner_"+tag,"saleReviewRef":"renew_sale_"+tag,"expiresAt":"2098-07-01T00:00:00Z",**extra})+")"
def scope(i,v,pending=True):
    return json.loads(run(proof+"SELECT w04_official_private.published_proof_scope("+quote(keys[i])+","+str(v)+","+str(pending).lower()+")"))
def observation(i,s,**extra):
    fields={"scope":s,"source":"ton_chain_direct" if i<3 else "telegram_creator"}
    if i==2:fields.update(giftSlug="revisiongift-123",giftTitle="Revision Gift #123")
    fields.update(extra)
    return "SELECT w04_official_private.record_published_ownership("+j(fields)+"||jsonb_build_object('observedAt',clock_timestamp()))"
def original():
    return run("SELECT "+ "||':'||".join("(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.asset_key)::text FROM w04_official_private."+t+" t WHERE asset_key=ANY("+klist+"))" for t in ("drafts","commercial","listing_hold","official_catalog","approved_sale_right","evidence")))
before=[read(i) for i in range(5)]
def route(i,v,operation):
    return "SELECT w04_official_private.published_operation_proof_scope("+quote(keys[i])+","+str(v)+","+quote(operation)+")"
# Current initial grant refresh on a valid listed channel, never a client route.
# Verify before taking the preservation snapshot used below.
for prefix in (root(),review,"SET ROLE anon;","SET ROLE authenticated;","SET ROLE service_role;"):
    run(prefix+route(3,before[3]["version"],"reprice"),False)
run(proof+route(3,before[3]["version"]-1,"reprice"),False)
run(proof+route(3,before[3]["version"],"relist"),False)
r=json.loads(run(proof+route(3,before[3]["version"],"reprice")))
assert r["route"]=="initial" and r["scope"]["assetKey"]==keys[3]
assert run(proof+observation(3,r["scope"]).replace("record_published_ownership","record_ownership"))=="t"
req(read(3)["state"]=="listed","proof dispatcher only permits proof role and exact current original grant")

# Simulate original legal and proof expiry for a published listing, not revoke.
run("UPDATE w04_official_private.approved_sale_right SET expires_at=clock_timestamp()-interval '1 day' WHERE asset_key="+quote(keys[1]))
run("UPDATE w04_official_private.evidence SET verified_until=clock_timestamp()-interval '2 days',sale_right_until=clock_timestamp()-interval '1 day' WHERE asset_key="+quote(keys[1]))
history=original();paid=run("SELECT jsonb_agg(to_jsonb(p))::text FROM public.paid_order p")
v=before[1]["version"]
for prefix in (root(),proof,"SET ROLE anon;","SET ROLE authenticated;","SET ROLE service_role;"):
    run(prefix+approval(1,v,"forged"),False)
for prefix in (root(),review,"SET ROLE anon;","SET ROLE authenticated;","SET ROLE service_role;"):
    run(prefix+"SELECT w04_official_private.published_proof_scope("+quote(keys[1])+","+str(v)+",true)",False)
for prefix in (review,proof,"SET ROLE anon;","SET ROLE authenticated;","SET ROLE service_role;",root("aal1")):
    run(prefix+change(1,v,"renew"),False)
run(root()+change(1,v,"renew"),False)
run(root()+change(1,v,"renew",grantId=actor),False)
run(review+approval(1,v-1,"stale"),False)
run(review+approval(1,v,"expired",expiresAt="2000-01-01T00:00:00Z"),False)
req(read(1)["state"]=="unavailable","expired grant unavailable; root cannot forge reviewer or provider")
g=json.loads(run(review+approval(1,v,"first")))["grantId"]
run(root()+change(1,v,"renew"),False)
run(review+approval(1,v,"duplicate"),False)
a=scope(1,v)
r=json.loads(run(proof+route(1,v,"renew")))
assert r["route"]=="published" and r["scope"]["grantId"]==g
b=r["scope"]
run(proof+route(1,v,"relist"),False)
run(proof+observation(1,a),False)
run(proof+observation(1,b,source="telegram_creator"),False)
assert run(proof+observation(1,b))=="t"
run(proof+observation(1,b),False)
# An unconsumed new grant is not automatically effective.
assert read(1)["state"]=="unavailable"
ack=json.loads(run(root()+change(1,v,"renew")))
assert ack["productId"]==before[1]["productId"] and ack["version"]==v+1 and ack["state"]=="listed"
req(read(1)["state"]=="listed" and read(1)["priceUnits"]==before[1]["priceUnits"],"new reviewed authorization + latest direct proof renews expired listing without changing price or product ID")
run(root()+change(1,v,"renew"),False)
run(root()+change(1,v+1,"renew"),False)
run(root()+change(1,v+1,"reprice",priceMode=ack["priceMode"],priceUnits=ack["priceUnits"]),False)
r=json.loads(run(proof+route(1,v+1,"reprice")))
assert r["route"]=="published" and r["scope"]["grantId"]==g
assert run(proof+observation(1,r["scope"]))=="t"
req(read(1)["state"]=="listed","proof dispatcher refreshes active renewed grant instead of original expired grant")
repriced=json.loads(run(root()+change(1,v+1,"reprice",priceMode="anchored_usdt",priceUnits="14700000")))
req(repriced["version"]==v+2 and repriced["productId"]==before[1]["productId"],"reprice uses effective new approval and fresh proof; SQL same price rejects")
# Delisted renewal must not reopen; explicit relist uses another new right.
v0=before[0]["version"];assert before[0]["state"]=="delisted"
run(review+approval(0,v0,"delisted_renew"))
s=scope(0,v0);assert run(proof+observation(0,s))=="t"
ack0=json.loads(run(root()+change(0,v0,"renew")))
assert ack0["state"]=="delisted" and read(0)["state"]=="delisted"
run(root()+change(0,v0+1,"relist"),False)
run(review+approval(0,v0+1,"relist"))
run(proof+route(0,v0+1,"reprice"),False)
r=json.loads(run(proof+route(0,v0+1,"relist")))
assert r["route"]=="published"
assert run(proof+observation(0,r["scope"]))=="t"
assert json.loads(run(root()+change(0,v0+1,"relist")))["state"]=="listed"
req(read(0)["version"]==v0+2 and read(0)["productId"]==before[0]["productId"],"renew preserves explicit delist; fresh new approval required for separate relist")
# Gift proof cannot substitute a different title, and sold stock never restores.
v2=before[2]["version"]
run(review+approval(2,v2,"gift"))
s=scope(2,v2);run(proof+observation(2,s,giftTitle="Wrong Gift #123"),False)
assert run(proof+observation(2,s))=="t"
run("UPDATE w04_official_private.published_grant_observation SET observed_at=clock_timestamp()-interval '10 minutes' WHERE grant_id="+quote(s["grantId"]))
run(root()+change(2,v2,"renew"),False)
s=scope(2,v2);assert run(proof+observation(2,s))=="t"
run("UPDATE w04_official_private.evidence SET inventory_state='sold' WHERE asset_key="+quote(keys[2]))
run(root()+change(2,v2,"renew"),False)
run("UPDATE w04_official_private.evidence SET inventory_state='reserved' WHERE asset_key="+quote(keys[2]))
assert json.loads(run(root()+change(2,v2,"renew")))["version"]==v2+1
req(read(2)["productMetadata"]==before[2]["productMetadata"],"gift canonical proof, freshness and sold-stock guards enforced")
# Two simultaneous root CAS attempts cannot consume same grant twice.
v3=before[3]["version"];run(review+approval(3,v3,"channel"));s=scope(3,v3);assert run(proof+observation(3,s))=="t"
def compete(_):
    try:return json.loads(run(root()+change(3,v3,"renew")))["version"]
    except AssertionError as e:
        if not any(x in str(e) for x in ("W04_LISTING_CAS_CONFLICT","duplicate key","serialize","lock timeout")):raise
        return None
with ThreadPoolExecutor(max_workers=2) as ex: outcomes=list(ex.map(compete,range(2)))
req(outcomes.count(v3+1)==1 and outcomes.count(None)==1,"concurrent renewal consumes grant exactly once")
# Old hard revocation and newly revoked effective grant fail closed.
run(review+approval(4,before[4]["version"],"hardrevoked"),False)
run(review+"SELECT w04_official_private.revoke_published_sale_right("+quote(keys[1])+","+quote(g)+",'revoked_new')")
assert read(1)["state"]=="unavailable"
run(proof+route(1,v+2,"reprice"),False)
req(read(1)["state"]=="unavailable","revoked current grant dispatcher refuses any fallback")
run(root()+change(1,v+2,"reprice",priceMode="fixed_gram",priceUnits="5"),False)
req(original()==history and run("SELECT jsonb_agg(to_jsonb(p))::text FROM public.paid_order p")==paid
 and all(not read(i)["checkoutEnabled"] for i in range(5)),"original catalogue, legal approval, evidence, paid snapshot and reserved inventory unchanged; revoked new right blocks sale")
