import test from "node:test";
import assert from "node:assert/strict";
import {w04UnifiedTarget,W04_FORMAL_REF,W04_FORMAL_URL,W04_FORMAL_ORIGIN} from "../../supabase/functions/_shared/w04-unified-target.mjs";
import {buildOfficialUploadService,buildOfficialReadOnlyService} from "../../supabase/functions/_shared/w04-official-upload-service.mjs";
import {createOfficialProductAdminHandler} from "../../supabase/functions/_shared/w04-official-product-handler.mjs";
import {createW04UnifiedApi,nativeW04Admission,confirmW04NativeWallet} from "../../src/lib/w04-unified-admin.ts";
import {createW04WriteHold,W04DefiniteRefusal} from "../../src/lib/w04-write-hold.ts";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",address="0:"+"a".repeat(64),key="ton:nft:"+address;
const target={url:W04_FORMAL_URL,key:"sb_publishable_fixture"};
const cfg={enabled:"true",projectRef:W04_FORMAL_REF,url:W04_FORMAL_URL,origin:W04_FORMAL_ORIGIN,expectedOrigin:W04_FORMAL_ORIGIN,key:target.key};
test("formal target exact and disabled by default; never fallback to other origin or key",()=>{
 assert.deepEqual(w04UnifiedTarget(cfg),target);
 for(const patch of [{enabled:"false"},{projectRef:"abcdefghijklmnopqrst"},{url:"https://else.invalid"},{origin:"https://else.invalid"},{expectedOrigin:"https://else.invalid"},{key:"sb_secret_fixture"},{key:"junk"}])assert.equal(w04UnifiedTarget({...cfg,...patch}),null);
});
test("formal backend activation and sole origin required before secrets or pool creation",async()=>{
 for(const patch of [{W04_UNIFIED_ADMIN_ENABLED:undefined},{W04_ADMIN_ALLOWED_ORIGINS:'["https://else.invalid"]'},{W04_ADMIN_ALLOWED_ORIGINS:'["https://freegment.com","https://else.invalid"]'},{SUPABASE_URL:"https://else.invalid"}]){
  const env={W04_OFFICIAL_UPLOAD_ENABLED:"true",W04_UNIFIED_ADMIN_ENABLED:"true",W04_TARGET_PROJECT_REF:W04_FORMAL_REF,SUPABASE_URL:W04_FORMAL_URL,W04_ADMIN_ALLOWED_ORIGINS:JSON.stringify([W04_FORMAL_ORIGIN]),...patch};
  const reads=[],h=buildOfficialUploadService({read:k=>{reads.push(k);return env[k]},Pool:class{constructor(){assert.fail("pool")}},composeAdmin:()=>assert.fail("admin")});
  assert.equal((await h()).status,503);assert.equal(reads.some(k=>k.includes("PASSWORD")),false);
 }
});
function handler(patch={},opts={}){
 const now=Math.floor(Date.now()/1000),calls=[],claims={sub:actor,session_id:sid,aal:"aal2",role:"authenticated",is_anonymous:false,exp:now+300,iss:W04_FORMAL_URL+"/auth/v1",aud:"authenticated",amr:[{method:"totp",timestamp:now}],...patch};
 const authCalls=[];const auth={getUser:async()=>{authCalls.push("getUser");return {data:{user:{id:actor,is_anonymous:false}}}},getClaims:async()=>{authCalls.push("getClaims");return {data:{claims}}}};
 const pool={connect:async()=>{calls.push("lease");return {query:async(q,p=[])=>{calls.push(q);
  if(q.includes("set_config"))calls.push(JSON.parse(p[0]));
  if(q.includes("FROM pg_catalog.pg_roles"))return {rows:[{value:true}]};
  if(q.includes("FROM pg_catalog.pg_proc"))return {rows:[{value:opts.missingNativeGate!==true}]};
  if(q.includes(".authorize()"))return {rows:[{value:opts.deny!==true}]};
  if(q.includes(".list_admin_products"))return {rows:[{value:{items:[],nextCursor:null}}]};
  if(q==="COMMIT")return {command:"COMMIT"};
  return {rows:[]};
 },release(){}}}};
 const run=createOfficialProductAdminHandler({pool,auth,projectUrl:W04_FORMAL_URL,allowedOrigins:[W04_FORMAL_ORIGIN]});
 return {calls,authCalls,run};
}
function req(action="check_access",items=[],origin=W04_FORMAL_ORIGIN){
 return new Request(W04_FORMAL_URL+"/functions/v1/w04-official-product-admin",{method:"POST",headers:{authorization:"Bearer synthetic","content-type":"application/json",...(origin===null?{}:{origin})},body:JSON.stringify({action,items})});
}
test("formal origin missing or wrong denied before authentication and DB",async()=>{
 for(const origin of [null,"https://else.invalid"]){const f=handler();assert.equal((await f.run(req("check_access",[],origin))).status,403);assert.deepEqual(f.calls,[])}
});
test("verified issuer/audience/TOTP and AAL2 mandatory before check_access",async()=>{
 const bad=[{iss:"https://else.invalid/auth/v1"},{aud:"anon"},{aal:"aal1"},{amr:[]},{amr:[{method:"password",timestamp:1}]},{amr:[{method:"totp",timestamp:Math.floor(Date.now()/1000)+100}]},{is_anonymous:true},{session_id:"invalid"},{exp:0}];
 for(const p of bad){const f=handler(p);assert.equal((await f.run(req())).status,403);assert.deepEqual(f.calls,[])}
});
test("every one of nine valid action shapes rejects AAL1 before DB lease",async()=>{
 const metadata={description:"fixture",price:{mode:"fixed_gram",amount:"1"}};
 const cases=[["check_access",[]],["list_admin_products",[{afterKey:null,pageSize:25}]],["upload_products",[{assetKey:key,kind:"username",metadata}]],
 ["resolve_identifiers",[{kind:"username",identifier:"fixture_name"}]],["read_listings",[{assetKey:key}]],["save_drafts",[{assetKey:key,kind:"username",expectedVersion:0,metadata}]],
 ["read_drafts",[{assetKey:key}]],["publish_listing",[{assetKey:key,expectedVersion:1}]],["change_published_listing",[{assetKey:key,expectedVersion:4,operation:"delist"}]]];
 for(const [action,items] of cases){const f=handler({aal:"aal1"});const r=await f.run(req(action,items));assert.equal(r.status,403,action);assert.deepEqual(f.calls,[])}
});
test("signed TOTP evidence projected narrowly; empty list legitimate; final authorize checked",async()=>{
 const f=handler({amr:[{method:"totp",timestamp:Math.floor(Date.now()/1000),extra:"drop"},{method:"password",timestamp:1}],extra:"drop"});
 const a=await f.run(req());assert.equal(a.status,200);assert.deepEqual(await a.json(),{success:true,items:[]});
 const l=await f.run(req("list_admin_products",[{afterKey:null,pageSize:25}]));assert.equal(l.status,200);assert.deepEqual(await l.json(),{success:true,items:[{items:[],nextCursor:null}]});
 const projected=f.calls.find(x=>typeof x==="object");
 assert.deepEqual(Object.keys(projected).sort(),["aal","amr","exp","is_anonymous","role","session_id","sub"]);assert.equal(projected.amr.length,1);assert.deepEqual(Object.keys(projected.amr[0]).sort(),["method","timestamp"]);
 assert.ok(f.calls.filter(x=>typeof x==="string"&&x.includes(".authorize()")).length>=4);
});
test("formal target with old or missing reviewed native SQL body must stop before role or claims binding",async()=>{
 const f=handler({}, {missingNativeGate:true});
 assert.equal((await f.run(req())).status,403);
 assert.ok(f.calls.some(q=>typeof q==="string"&&q.includes("FROM pg_catalog.pg_proc")));
 assert.equal(f.calls.some(q=>typeof q==="string"&&(q.includes("SET LOCAL ROLE")||q.includes("set_config")||q==="COMMIT")),false);
 assert.ok(f.calls.includes("ROLLBACK"));
});
test("private authorization denial cannot become success or commit",async()=>{
 const f=handler({}, {deny:true});assert.equal((await f.run(req())).status,403);assert.equal(f.calls.includes("COMMIT"),false);assert.ok(f.calls.includes("ROLLBACK"));
});
function clientFixture(){
 const now=1700000000000,scope={actor,key:JSON.stringify([actor,sid]),aal:"aal2",expiresAt:now+600000};
 const token="synthetic."+Buffer.from(JSON.stringify({sub:actor,session_id:sid,aal:"aal2",exp:now/1000+600})).toString("base64url")+".synthetic";
 let time=now,live=true,read=()=>Promise.resolve({access_token:token,user:{id:actor,is_anonymous:false}}),calls=[];
 const d={target,expected:scope,read:()=>read(),live:()=>live,now:()=>time,fetcher:async(url,init)=>{calls.push([url,init]);return Response.json({success:true,items:[]})},receiptExpires:now+300000};
 return {d,calls,scope,expire:()=>{time=now+300000},invalidate:()=>{live=false},change:()=>{read=()=>Promise.resolve(null)}};
}
test("same native AAL2/fast only; no wallet-only or unknown mode",()=>{
 const a={actor,address,sessionKey:"synthetic",sessionAal:"aal2",fast:true,walletOnly:false};
 assert.equal(nativeW04Admission(a),true);
 for(const x of [{walletOnly:true},{walletOnly:undefined},{fast:false},{sessionAal:"aal1"},{sessionKey:""}])assert.equal(nativeW04Admission({...a,...x}),false);
});
test("client all calls stay on one fixed Edge and stop at receipt/session boundary",async()=>{
 const x=clientFixture(),api=createW04UnifiedApi(x.d);await api.checkAccess();assert.equal(x.calls.length,1);
 assert.equal(x.calls[0][0],W04_FORMAL_URL+"/functions/v1/w04-official-product-admin");assert.equal(x.calls[0][1].redirect,"error");
 x.expire();await assert.rejects(api.checkAccess());assert.equal(x.calls.length,1);
 const y=clientFixture(),a=createW04UnifiedApi(y.d);y.change();await assert.rejects(a.checkAccess());assert.equal(y.calls.length,0);
});
test("wallet receipt original five-minute limit; wallet-only cannot invoke",async()=>{
 const x=clientFixture(),admission={actor,address,sessionKey:x.scope.key,sessionAal:"aal2",fast:true,walletOnly:false};
 let calls=0;
 const d={...x.d,admission,address,stateInit:"synthetic",sign:async()=>assert.fail("no signature needed in fixture"),fetcher:async()=>{calls++;return Response.json({mode:"wallet",verified:true,expires_at:new Date(x.d.now()+300000).toISOString()})}};
 assert.equal(await confirmW04NativeWallet(d),x.d.now()+300000);assert.equal(calls,1);
 await assert.rejects(confirmW04NativeWallet({...d,admission:{...admission,walletOnly:true}}));assert.equal(calls,1);
 await assert.rejects(confirmW04NativeWallet({...d,fetcher:async()=>Response.json({mode:"wallet",verified:true,expires_at:new Date(x.d.now()+300001).toISOString()})}));
});
function holdFixture(){
 const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};let live=true,changed=0;
 let tail=Promise.resolve();
 const exclusive=work=>{const next=tail.then(work);tail=next.catch(()=>{});return next};
 const make=(scope="a".repeat(64))=>createW04WriteHold({storage:()=>storage,exclusive,scope,live:()=>live,changed:()=>{changed++}});
 return {make,data,expire:()=>{live=false},resume:()=>{live=true},get changes(){return changed}};
}
const intent={action:"reprice",items:[{assetKey:key,expectedVersion:4}]};
test("persistent exact write latch before dispatch, normal confirmed ACK clears",async()=>{
 const f=holdFixture(),h=f.make();assert.equal(h.inspect().blocked,false);
 const value=await h.run(intent,async()=>{assert.deepEqual(h.inspect().marker.items,intent.items);assert.equal(f.make().inspect().blocked,true);return "verified ACK"});
 assert.equal(value,"verified ACK");assert.equal(h.inspect().blocked,false);assert.equal(f.changes,2);
});
test("unknown ACK persists across route remount, receipt expiry, reload and new session",async()=>{
 const f=holdFixture(),h=f.make();await assert.rejects(h.run(intent,async()=>{f.expire();throw Error("network timeout")}));
 f.resume();assert.deepEqual(f.make().inspect().marker.items,intent.items);
 assert.deepEqual(f.make("b".repeat(64)).inspect(),{blocked:true,marker:null});
 await assert.rejects(f.make().run(intent,async()=>assert.fail("replayed")));assert.equal(f.make().inspect().blocked,true);
});
test("only explicit refusal under still-live scope may clear; invalidation never does",async()=>{
 const f=holdFixture(),h=f.make();await assert.rejects(h.run(intent,async()=>{throw new W04DefiniteRefusal("FORBIDDEN")}));assert.equal(h.inspect().blocked,false);
 await assert.rejects(h.run(intent,async()=>{f.expire();throw new W04DefiniteRefusal("FORBIDDEN")}));assert.equal(h.inspect().blocked,true);
});
test("parallel tabs serialize; second must refuse when first has unknown result",async()=>{
 const f=holdFixture(),h=f.make(),h2=f.make();let dispatch=0;
 const a=h.run(intent,async()=>{dispatch++;throw Error("unknown")});
 const b=h2.run(intent,async()=>{dispatch++;return true});
 await Promise.allSettled([a,b]);assert.equal(dispatch,1);assert.equal(h2.inspect().blocked,true);
});

test("formal phase one denies all seven other actions before Auth or database work",async()=>{
 const metadata={description:"fixture",price:{mode:"fixed_gram",amount:"1"}};
 const cases=[["upload_products",[{assetKey:key,kind:"username",metadata}]],
 ["resolve_identifiers",[{kind:"username",identifier:"fixture_name"}]],["read_listings",[{assetKey:key}]],
 ["save_drafts",[{assetKey:key,kind:"username",expectedVersion:0,metadata}]],["read_drafts",[{assetKey:key}]],
 ["publish_listing",[{assetKey:key,expectedVersion:1}]],
 ...["delist","renew","relist","reprice"].map(operation=>["change_published_listing",[{assetKey:key,expectedVersion:4,operation,...(operation==="reprice"?{price:metadata.price}:{})}]])];
 for(const [action,items] of cases){
  const f=handler();const r=await f.run(req(action,items));
  assert.equal(r.status,403,action);assert.deepEqual(await r.json(),{success:false,error:"FORBIDDEN"});
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.authCalls,[]);
 }
 const f=handler();assert.equal((await f.run(req("unknown_action",[]))).status,400);assert.deepEqual(f.authCalls,[]);
});
test("formal read-only service defaults closed, rejects incompatible config and never loads proof or write provider",async()=>{
 const env={W04_OFFICIAL_READONLY_ENABLED:"true",W04_UNIFIED_ADMIN_ENABLED:"true",W04_TARGET_PROJECT_REF:W04_FORMAL_REF,
 SUPABASE_URL:W04_FORMAL_URL,W04_ADMIN_ALLOWED_ORIGINS:JSON.stringify([W04_FORMAL_ORIGIN]),W04_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",
 W04_DB_HOST:"db."+W04_FORMAL_REF+".supabase.co",W04_DB_PORT:"5432",W04_DB_CA_PEM:"-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----",W04_UPLOAD_DB_PASSWORD:"synthetic"};
 for(const patch of [{W04_OFFICIAL_READONLY_ENABLED:undefined},{W04_OFFICIAL_UPLOAD_ENABLED:"true"},{W04_UNIFIED_ADMIN_ENABLED:undefined},{W04_TARGET_PROJECT_REF:"abcdefghijklmnopqrst"},
 {SUPABASE_URL:"https://else.invalid"},{W04_ADMIN_ALLOWED_ORIGINS:'["https://else.invalid"]'},{W04_AUTH_PUBLISHABLE_KEY:"sb_secret_fixture"}]){
  const reads=[];const run=buildOfficialReadOnlyService({read:k=>{reads.push(k);return {...env,...patch}[k]},Pool:class{constructor(){assert.fail("pool")}},composeAdmin:()=>assert.fail("compose")});
  assert.equal((await run()).status,503);assert.equal(reads.some(k=>k.includes("PASSWORD")),false);
 }
 const reads=[],configs=[];class Pool{constructor(c){configs.push(c)}on(){}}
 const f=handler();const run=buildOfficialReadOnlyService({read:k=>{reads.push(k);return env[k]},Pool,composeAdmin:o=>{
   assert.equal(o.projectUrl,W04_FORMAL_URL);assert.deepEqual(o.allowedOrigins,[W04_FORMAL_ORIGIN]);
   assert.equal(Object.hasOwn(o,"prepareUpload")||Object.hasOwn(o,"preparePublished"),false);return f.run;
 }});
 assert.equal(configs.length,1);assert.equal(configs[0].user,"w04_official_draft_backend");
 assert.equal(reads.some(k=>k.includes("PROOF")||k.includes("OBSERVER")||k.includes("TON_API")),false);
 assert.equal((await run(req())).status,200);
 assert.equal((await run(req("list_admin_products",[{afterKey:null,pageSize:25}]))).status,200);
});
test("formal client limits phase one before network dispatch",async()=>{
 const f=clientFixture(),api=createW04UnifiedApi(f.d);
 for(const fn of [()=>api.readOfficialDrafts([key]),()=>api.readOfficialListings([key]),()=>api.resolveOfficialProductIdentifiers([{kind:"username",identifier:"fixture_name"}]),()=>api.uploadOfficialProducts([]),()=>api.saveOfficialDrafts([]),()=>api.publishOfficialDrafts([]),()=>api.changePublishedListing({assetKey:key,expectedVersion:1,operation:"delist"})])await assert.rejects(fn,/FORBIDDEN/);
 assert.deepEqual(f.calls,[]);
});
