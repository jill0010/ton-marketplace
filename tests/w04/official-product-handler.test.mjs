import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialProductHandler,createOfficialProductAdminHandler} from "../../supabase/functions/_shared/w04-official-product-handler.mjs";
const projectUrl="https://abcdefghijklmnopqrst.supabase.co";
const key="ton:nft:0:"+"a".repeat(64),other="telegram:chat:-123456";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222";
const meta={description:"text only",price:{mode:"fixed_gram",amount:"1.000000001"}};
const uploadItem=(assetKey=key,metadata=meta,kind=assetKey===key?"username":"channel")=>({assetKey,kind,metadata});
const req=(body,method="POST",token="synthetic")=>new Request("https://fixture.invalid",{method,headers:{"content-type":"application/json",authorization:"Bearer "+token},body:method==="POST"?JSON.stringify(body):undefined});
function fixture({claims={},principal=true,deny=false,error,ack,commit="COMMIT",admin=false,prepareUpload,missing=false,resolved,resolveGiftLink}={}){
  const calls=[],release=[];
  const auth={getUser:async t=>{assert.equal(t,"synthetic");return {data:{user:{id:actor,is_anonymous:false}}};},getClaims:async()=>({data:{claims:{iss:projectUrl+"/auth/v1",aud:"authenticated",amr:[{method:"totp",timestamp:Math.floor(Date.now()/1000)}],sub:actor,session_id:sid,role:"authenticated",aal:"aal2",is_anonymous:false,exp:Math.floor(Date.now()/1000)+600,...claims}}})};
  const db={async query(sql,params=[]){
    calls.push([sql,params]);
    if(sql.includes("FROM pg_catalog.pg_roles"))return {rows:[{value:principal}]};
    if(sql.includes(".authorize()"))return {rows:[{value:!deny}]};
    if(sql.includes(".resolve_upload_identifiers"))return {rows:[{value:resolved??JSON.parse(params[0]).map(x=>({...x,assetKey:null}))}]};
    if(sql.includes(".upload_and_publish_batch")){
      if(error)throw error;
      return {rows:[{value:ack??JSON.parse(params[0]).map(x=>({assetKey:x.assetKey,version:3,state:"listed",productId:sid}))}]};
    }
    if(sql.includes(".read_publication_batch")&&missing)return {rows:[{value:params[0].map(assetKey=>({assetKey,version:null,state:"missing",productId:null,product:null}))}]};
    if(sql.includes(".read_publication_batch"))return {rows:[{value:ack??params[0].map(assetKey=>({assetKey,version:3,state:"listed",productId:sid,product:{id:sid,type:"gift",name:"Plush Pepe #123",description:"",productMetadata:{telegram_url:"https://t.me/nft/plushpepe-123"},priceMode:"anchored_usdt",priceUnits:"1234",currency:"GRAM",deliveryMode:"manual",checkoutEnabled:false}}))}]};
    if(sql==="COMMIT")return {command:commit};
    return {rows:[]};
  },release(discard){release.push(discard);}};
  return {run:(admin?createOfficialProductAdminHandler:createOfficialProductHandler)({pool:{connect:async()=>db},auth,projectUrl,prepareUpload,resolveGiftLink,allowedOrigins:["https://admin.fixture.invalid"]}),calls,release};
}
const upload=(items=[uploadItem()])=>req({action:"upload_products",items});
const read=()=>req({action:"read_listings",items:[{assetKey:key}]});
test("one upload for single/batch with exact decimals, one committed listing mutation",async()=>{
  const f=fixture(),usdt={...meta,price:{mode:"anchored_usdt",amount:"12.345678"}};
  const r=await f.run(upload([uploadItem(),uploadItem(other,usdt)]));
  assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");
  assert.deepEqual(await r.json(),{ok:true,items:[key,other].map(assetKey=>({assetKey,version:3,state:"listed",productId:sid}))});
  const calls=f.calls.filter(([q])=>q.includes(".upload_and_publish_batch"));assert.equal(calls.length,1);
  const rows=JSON.parse(calls[0][1][0]);assert.equal(rows[0].metadata.priceUnits,"1000000001");assert.equal(rows[1].metadata.priceUnits,"12345678");
  assert.equal(f.calls[0][0],"BEGIN ISOLATION LEVEL READ COMMITTED");assert.equal(f.calls.at(-1)[0],"COMMIT");assert.deepEqual(f.release,[false]);
});
test("no old steps, client authority, media, proof, derived name or CAS override",async()=>{
  const invalid=[
    ...["save_drafts","read_drafts","reserve_listing","cancel_reservation","publish_listing","request_admission","read_admission","submit_media","approve_admission","record_ownership"].map(action=>({action,items:[uploadItem()]})),
    ...[{actor:sid},{verificationRef:"forged"},{expectedVersion:0},{checkoutEnabled:true}].map(extra=>({action:"upload_products",items:[{...uploadItem(),...extra}]})),
    ...[{price:{mode:"fixed_gram",amount:1}},{price:{mode:"anchored_usdt",amount:"1.0000001"}},{price:{mode:"fixed_gram",amount:"1000000000.000000001"}},{mediaRef:"https://fixture.invalid/x"},{name:"override"},{description:"bad\u0000name"}].map(extra=>({action:"upload_products",items:[uploadItem(key,{...meta,...extra})]})),
    {action:"upload_products",items:[uploadItem(),uploadItem()]},{action:"upload_products",items:[uploadItem(key,meta,"channel")]}
  ];
  for(const body of invalid){const f=fixture();const r=await f.run(req(body));assert.equal(r.status,400);assert.equal(f.calls.length,0);}
});
test("Bot HOLD rejects the mixed batch before any database access",async()=>{
  const f=fixture(),r=await f.run(upload([uploadItem(),uploadItem("telegram:user:123456",meta,"bot")]));
  assert.equal(r.status,409);assert.deepEqual(await r.json(),{ok:false,error:"BOT_OWNERSHIP_HOLD"});assert.equal(f.calls.length,0);
});
test("wrong method and oversized body rejected before DB request",async()=>{
  const f=fixture();assert.equal((await f.run(req(null,"GET"))).status,405);
  const oversized=new Request("https://fixture.invalid",{method:"POST",headers:{"content-type":"application/json"},body:"x".repeat(512*1024+1)});
  assert.equal((await f.run(oversized)).status,400);assert.equal(f.calls.length,0);
});
test("verified identity mismatch, DB principal or native authorization denies",async()=>{
  for(const opts of [{claims:{iss:projectUrl+"/auth/v1",aud:"authenticated",amr:[{method:"totp",timestamp:Math.floor(Date.now()/1000)}],sub:sid}},{principal:false},{deny:true}]){
    const f=fixture(opts),r=await f.run(upload());
    assert.ok([403,503].includes(r.status));assert.ok(!f.calls.some(([q])=>q.includes(".upload_and_publish_batch")));
    if(f.calls.length)assert.equal(f.calls.at(-1)[0],"ROLLBACK");
  }
});
test("bad ACK, private data or partial batch result rolls back before COMMIT",async()=>{
  for(const ack of [[{assetKey:key,version:999,state:"listed",productId:sid}],[{assetKey:key,version:3,state:"listed",productId:sid,ownerSubject:"private"}],[]]){
    const f=fixture({ack});assert.equal((await f.run(upload())).status,503);assert.equal(f.calls.at(-1)[0],"ROLLBACK");
  }
  const g=fixture({error:Object.assign(new Error("secret SQL/internal path"),{code:"23505"})});
  const r=await g.run(upload());assert.equal(r.status,409);assert.deepEqual(await r.json(),{ok:false,error:"UPLOAD_OR_INVENTORY_CONFLICT"});assert.equal(g.calls.at(-1)[0],"ROLLBACK");
});
test("ambiguous COMMIT never returns success or retries",async()=>{
  const f=fixture({commit:"ROLLBACK"}),r=await f.run(upload());
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,error:"COMMIT_UNKNOWN_HOLD"});
  assert.equal(f.calls.filter(([q])=>q==="COMMIT").length,1);assert.deepEqual(f.release,[true]);
});
test("exact lookup reconciles listing; gift official URI only, non-gift no media",async()=>{
  const f=fixture(),r=await f.run(read());assert.equal(r.status,200);
  const row=(await r.json()).items[0];assert.equal(row.state,"listed");assert.deepEqual(row.product.productMetadata,{telegram_url:"https://t.me/nft/plushpepe-123"});assert.equal(row.product.checkoutEnabled,false);
  const valid={...row,product:{...row.product,type:"username",productMetadata:{}}};
  assert.equal((await fixture({ack:[valid]}).run(read())).status,200);
  for(const product of [{...row.product,productMetadata:{telegram_url:"https://other.invalid/a"}},{...row.product,type:"username"},{...row.product,checkoutEnabled:true},{...row.product,ownerSubject:"private"}]){
    const g=fixture({ack:[{...row,product}]});assert.equal((await g.run(read())).status,503);assert.equal(g.calls.at(-1)[0],"ROLLBACK");
  }
});
test("management backend envelope and origin gate preserve server authorization",async()=>{
  const f=fixture({admin:true});
  const request=origin=>new Request("https://fixture.invalid",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer synthetic",origin},body:JSON.stringify({action:"upload_products",items:[uploadItem()]})});
  assert.equal((await f.run(request("https://bad.fixture.invalid"))).status,403);assert.equal(f.calls.length,0);
  const r=await f.run(request("https://admin.fixture.invalid"));
  assert.equal(r.headers.get("access-control-allow-origin"),"https://admin.fixture.invalid");assert.equal((await r.json()).success,true);
  const denied=fixture({admin:true,deny:true});assert.equal((await denied.run(request("https://admin.fixture.invalid"))).status,403);
});

test("automatic proof only after root and missing listing; then exactly one business mutation",async()=>{
  let f;const observed=[];
  f=fixture({missing:true,prepareUpload:async keys=>{assert.equal(f.calls.at(-1)[0],"COMMIT");assert.deepEqual(f.release,[false]);observed.push(keys);return true;}});
  const r=await f.run(upload([uploadItem(),uploadItem(other)]));
  assert.equal(r.status,200);assert.deepEqual(observed,[[key,other]]);
  assert.equal(f.calls.filter(([q])=>q.includes(".upload_and_publish_batch")).length,1);
  assert.equal(f.calls.filter(([q])=>q==="COMMIT").length,2);
});
test("denied, occupied, invalid or Bot cannot trigger proof; failed proof never publishes",async()=>{
  for(const opts of [{principal:false,missing:true},{deny:true,missing:true},{missing:false}]){
    let calls=0;const f=fixture({...opts,prepareUpload:async()=>{calls++;return true}});
    assert.notEqual((await f.run(upload())).status,200);assert.equal(calls,0);
  }
  let calls=0;const f=fixture({missing:true,prepareUpload:async()=>{calls++;return false}});
  assert.equal((await f.run(upload([uploadItem(),uploadItem("telegram:user:123",meta,"bot")]))).status,409);assert.equal(calls,0);
  const r=await f.run(upload());assert.equal(r.status,409);assert.equal((await r.json()).error,"OWNERSHIP_OR_SALE_RIGHT_HOLD");assert.equal(calls,1);
  assert.equal(f.calls.filter(([q])=>q.includes(".upload_and_publish_batch")).length,0);
  assert.equal((await f.run(read())).status,200);assert.equal(calls,1);
});

test("exact authorized alias resolution is read-only; gift locator only after released root lease",async()=>{
 const gift="ton:nft:0:"+"b".repeat(64),aliases=[{kind:"username",identifier:"fixture_name"},{kind:"channel",identifier:"@fixture_channel"},{kind:"gift",identifier:"plushpepe-123"}];
 let f,reads=0;f=fixture({resolved:aliases.map((x,i)=>({...x,assetKey:[key,other,null][i]})),resolveGiftLink:async slug=>{
  assert.equal(slug,"plushpepe-123");assert.equal(f.calls.at(-1)[0],"COMMIT");assert.deepEqual(f.release,[false]);reads++;return gift;
 },prepareUpload:async()=>assert.fail("resolution must not start proof")});
 const r=await f.run(req({action:"resolve_identifiers",items:aliases}));assert.equal(r.status,200);
 assert.deepEqual((await r.json()).items,aliases.map((x,i)=>({...x,assetKey:[key,other,gift][i]})));
 assert.equal(reads,1);assert.equal(f.calls.filter(([q])=>q.includes(".resolve_upload_identifiers")).length,1);
 assert.ok(!f.calls.some(([q])=>q.includes(".upload_and_publish_batch")));
});
test("alias resolution refuses unauthorized, unresolved, ambiguous, wrong-kind and malformed results",async()=>{
 const alias={kind:"gift",identifier:"plushpepe-123"};let reads=0;
 for(const opts of [{deny:true},{principal:false},{resolved:[{...alias,assetKey:other}]},{resolved:[]},{resolved:[{...alias,assetKey:key,ownerSubject:"private"}]}]){
  const f=fixture({...opts,resolveGiftLink:async()=>{reads++;return key}});
  assert.notEqual((await f.run(req({action:"resolve_identifiers",items:[alias]}))).status,200);
 }
 assert.equal(reads,0);
 const f=fixture({resolveGiftLink:async()=>{reads++;return key}});
 assert.equal((await f.run(req({action:"resolve_identifiers",items:[{kind:"username",identifier:"unknown_name"}]}))).status,409);
 const dup=[alias,{kind:"gift",identifier:"different-123"}];
 assert.equal((await fixture({resolved:dup.map(a=>({...a,assetKey:key}))}).run(req({action:"resolve_identifiers",items:dup}))).status,409);
 for(const bad of [{kind:"bot",identifier:"@fixture_bot"},{...alias,identifier:"https://other.invalid/nft/x"},{...alias,owner:"fake"}]){
  const z=fixture();assert.notEqual((await z.run(req({action:"resolve_identifiers",items:[bad]}))).status,200);assert.equal(z.calls.length,0);
 }
 assert.equal(reads,0);
});
test("resolved alias forwarded as assertion, never as name; mismatch rolls back",async()=>{
 const item={...uploadItem(),identifier:"fixture_name"};const f=fixture();
 assert.equal((await f.run(upload([item]))).status,200);
 const actual=JSON.parse(f.calls.find(([q])=>q.includes(".upload_and_publish_batch"))[1][0])[0];
 assert.equal(actual.identifier,"fixture_name");assert.equal(actual.metadata.name,undefined);
 const bad=fixture({error:Object.assign(Error("W04_IDENTIFIER_HOLD"),{code:"P0001"})});
 const r=await bad.run(upload([item]));assert.equal(r.status,409);assert.equal((await r.json()).error,"IDENTIFIER_RESOLUTION_HOLD");assert.equal(bad.calls.at(-1)[0],"ROLLBACK");
});

test("W04 activation readiness: data-free access check uses only existing AAL2 root predicate",async()=>{
  let prepared=0;
  const f=fixture({admin:true,prepareUpload:async()=>{prepared++;return true;}});
  const r=await f.run(req({action:"check_access",items:[]}));
  assert.deepEqual(await r.json(),{success:true,items:[]});
  assert.equal(r.status,200);
  assert.equal(prepared,0);
  assert.equal(f.calls.filter(([q])=>q.includes(".authorize()")).length,2);
  assert.equal(f.calls.at(-1)[0],"COMMIT");
  assert.ok(!f.calls.some(([q])=>/\.read_publication_batch|\.resolve_upload_identifiers|\.upload_and_publish_batch/.test(q)));
});
test("W04 activation readiness: deny AAL1, wrong root, incorrect principal and nonempty access check",async()=>{
  for(const opts of [{claims:{aal:"aal1"}},{deny:true},{principal:false}]){
    const f=fixture(opts),r=await f.run(req({action:"check_access",items:[]}));
    assert.ok([403,503].includes(r.status));
    if(opts.claims)assert.equal(f.calls.length,0);
    else assert.equal(f.calls.at(-1)[0],"ROLLBACK");
  }
  for(const body of [{action:"check_access",items:[{assetKey:key}]},{action:"upload_products",items:[]},{action:"check_access",items:[],actor}]){
    const f=fixture(),r=await f.run(req(body));assert.equal(r.status,400);assert.equal(f.calls.length,0);
  }
  const f=fixture({claims:{aal:"aal1"}});
  assert.equal((await f.run(upload())).status,403);assert.equal(f.calls.length,0);
});
