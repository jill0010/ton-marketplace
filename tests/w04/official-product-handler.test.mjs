import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialProductHandler,createOfficialProductAdminHandler} from "../../supabase/functions/_shared/w04-official-product-handler.mjs";
const key="ton:nft:0:"+"a".repeat(64),other="telegram:chat:-123456";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222";
const meta={name:"Synthetic official",description:"text only",mediaRef:null,price:{mode:"fixed_gram",amount:"1.000000001"}};
const saveItem=(assetKey=key,expectedVersion=0,metadata=meta)=>({assetKey,expectedVersion,metadata});
const req=(body,method="POST",token="synthetic")=>new Request("https://fixture.invalid",{method,headers:{"content-type":"application/json",authorization:"Bearer "+token},body:method==="POST"?JSON.stringify(body):undefined});
function fixture({claims={},principal=true,deny=false,error,ack,commit="COMMIT",admin=false}={}){
  const calls=[],release=[];
  const auth={getUser:async t=>{assert.equal(t,"synthetic");return {data:{user:{id:actor,is_anonymous:false}}};},getClaims:async()=>({data:{claims:{sub:actor,session_id:sid,role:"authenticated",aal:"aal2",is_anonymous:false,exp:Math.floor(Date.now()/1000)+600,...claims}}})};
  const db={async query(sql,params=[]){
    calls.push([sql,params]);
    if(sql.includes("FROM pg_catalog.pg_roles"))return {rows:[{value:principal}]};
    if(sql.includes(".authorize()"))return {rows:[{value:!deny}]};
    if(sql.includes(".read_commercial_batch"))return {rows:[{value:ack??params[0].map(assetKey=>({assetKey,version:2,state:"held",metadata:{name:"synthetic",description:"",mediaRef:null,priceMode:"anchored_usdt",priceUnits:"1234",draftVersion:2}}))}]};
    if(sql.includes(".publish_batch")){
      if(error)throw error;
      return {rows:[{value:ack??JSON.parse(params[0]).map(x=>({assetKey:x.assetKey,version:x.expectedVersion+1,state:"listed",productId:sid}))}]};
    }
    if(sql.includes(".read_publication_batch"))return {rows:[{value:ack??params[0].map(assetKey=>({assetKey,version:3,state:"listed",productId:sid,product:{id:sid,type:"gift",name:"synthetic",description:"",mediaRef:"approved",priceMode:"anchored_usdt",priceUnits:"1234",currency:"GRAM",deliveryMode:"manual",checkoutEnabled:false}}))}]};
    if(sql.includes(".save_commercial_batch")||sql.includes(".change_listing_hold")){
      if(error)throw error;
      const state=sql.includes(".save_commercial_batch")||params[1]===false?"draft":"held";
      return {rows:[{value:ack??JSON.parse(params[0]).map(x=>({assetKey:x.assetKey,version:x.expectedVersion+1,state}))}]};
    }
    if(sql==="COMMIT")return {command:commit};
    return {rows:[]};
  },release(discard){release.push(discard);}};
  return {run:(admin?createOfficialProductAdminHandler:createOfficialProductHandler)({pool:{connect:async()=>db},auth,allowedOrigins:["https://admin.fixture.invalid"]}),calls,release};
}
test("trusted HTTP single/batch save exact decimal strings and one transaction",async()=>{
  const f=fixture(), usdt={...meta,price:{mode:"anchored_usdt",amount:"12.345678"},mediaRef:"fixture-media"};
  const r=await f.run(req({action:"save_drafts",items:[saveItem(),saveItem(other,2,usdt)]}));
  assert.equal(r.status,200);assert.equal(r.headers.get("cache-control"),"no-store");
  assert.deepEqual(await r.json(),{ok:true,items:[{assetKey:key,version:1,state:"draft"},{assetKey:other,version:3,state:"draft"}]});
  const params=f.calls.find(([q])=>q.includes(".save_commercial_batch"))[1];
  const rows=JSON.parse(params[0]);assert.equal(rows[0].metadata.priceUnits,"1000000001");assert.equal(rows[1].metadata.priceUnits,"12345678");
  assert.equal(f.calls[0][0],"BEGIN ISOLATION LEVEL READ COMMITTED");assert.equal(f.calls.at(-1)[0],"COMMIT");assert.deepEqual(f.release,[false]);
});
test("reserve and cancel produce private hold only with exact CAS",async()=>{
  for(const [action,held] of [["reserve_listing",true],["cancel_reservation",false]]){
    const f=fixture();const r=await f.run(req({action,items:[{assetKey:key,expectedVersion:7}]}));
    assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,items:[{assetKey:key,version:8,state:held?"held":"draft"}]});
    assert.equal(f.calls.find(([q])=>q.includes(".change_listing_hold"))[1][1],held);
  }
});
test("no client authority, proof, public price or route injection",async()=>{
  const invalid=[
    {action:"save_drafts",items:[{...saveItem(),actor:sid}]},
    {action:"save_drafts",items:[{...saveItem(),verificationRef:"forged"}]},
    {action:"save_drafts",items:[saveItem(key,0,{...meta,price:{mode:"fixed_gram",amount:1}})]},
    {action:"save_drafts",items:[saveItem(key,0,{...meta,price:{mode:"anchored_usdt",amount:"1.0000001"}})]},
    {action:"save_drafts",items:[saveItem(key,0,{...meta,price:{mode:"fixed_gram",amount:"1000000000.000000001"}})]},
    {action:"save_drafts",items:[saveItem(key,0,{...meta,mediaRef:"https://fixture.invalid/x"})]},
    {action:"save_drafts",items:[saveItem(key,0,{...meta,name:"bad\u0000name"})]},
    {action:"save_drafts",items:[saveItem(),saveItem()]},
    {action:"save_drafts",items:[saveItem(key,Number.MAX_SAFE_INTEGER)]},
    {action:"publish",items:[{assetKey:key,expectedVersion:1}]},
    {action:"reserve_listing",items:[{assetKey:key,expectedVersion:0}]},
  ];
  for(const body of invalid){const f=fixture();const r=await f.run(req(body));assert.equal(r.status,400);assert.equal(f.calls.length,0);}
});
test("wrong method and oversized body rejected before DB request",async()=>{
  const f=fixture();assert.equal((await f.run(req(null,"GET"))).status,405);
  const oversized=new Request("https://fixture.invalid",{method:"POST",headers:{"content-type":"application/json"},body:"x".repeat(512*1024+1)});
  assert.equal((await f.run(oversized)).status,400);assert.equal(f.calls.length,0);
});
test("verified identity mismatch, DB principal or native authorization denies",async()=>{
  for(const opts of [{claims:{sub:sid}},{principal:false},{deny:true}]){
    const f=fixture(opts);const r=await f.run(req({action:"save_drafts",items:[saveItem()]}));
    assert.ok([403,503].includes(r.status));assert.ok(!f.calls.some(([q])=>q.includes(".save_commercial_batch")));
    if(f.calls.length)assert.equal(f.calls.at(-1)[0],"ROLLBACK");
  }
});
test("bad DB acknowledgment or conflict rolls back and hides details",async()=>{
  const f=fixture({ack:[{assetKey:key,version:999,state:"draft"}]});
  assert.equal((await f.run(req({action:"save_drafts",items:[saveItem()]}))).status,503);
  assert.equal(f.calls.at(-1)[0],"ROLLBACK");
  const g=fixture({error:Object.assign(new Error("secret SQL/internal path"),{code:"23505"})});
  const r=await g.run(req({action:"reserve_listing",items:[{assetKey:key,expectedVersion:1}]}));
  assert.equal(r.status,409);assert.deepEqual(await r.json(),{ok:false,error:"DRAFT_OR_INVENTORY_CONFLICT"});assert.equal(g.calls.at(-1)[0],"ROLLBACK");
});
test("ambiguous commit HOLD, no success ACK, no retry",async()=>{
  const f=fixture({commit:"ROLLBACK"});
  const r=await f.run(req({action:"save_drafts",items:[saveItem()]}));
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{ok:false,error:"COMMIT_UNKNOWN_HOLD"});
  assert.equal(f.calls.filter(([q])=>q==="COMMIT").length,1);assert.deepEqual(f.release,[true]);
});

test("trusted exact-key read reconciles held version without proof disclosures",async()=>{
  const f=fixture();const r=await f.run(req({action:"read_drafts",items:[{assetKey:key}]}));
  assert.equal(r.status,200);const body=await r.json();assert.equal(body.items[0].state,"held");assert.equal(body.items[0].metadata.priceUnits,"1234");
  assert.ok(!JSON.stringify(body).includes("verificationRef"));assert.equal(f.calls.at(-1)[0],"COMMIT");
  const bad=fixture({ack:[{assetKey:key,state:"held",version:2,metadata:null,actor:sid}]});
  assert.equal((await bad.run(req({action:"read_drafts",items:[{assetKey:key}]}))).status,503);assert.equal(bad.calls.at(-1)[0],"ROLLBACK");
});

test("official publication exact CAS and sanitized projection; no payment switch",async()=>{
  const f=fixture();
  const r=await f.run(req({action:"publish_listing",items:[{assetKey:key,expectedVersion:2}]}));
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,items:[{assetKey:key,version:3,state:"listed",productId:sid}]});
  assert.equal(f.calls.at(-1)[0],"COMMIT");
  const read=await f.run(req({action:"read_listings",items:[{assetKey:key}]}));
  assert.equal(read.status,200);assert.equal((await read.json()).items[0].product.checkoutEnabled,false);
  for(const item of [{assetKey:key,expectedVersion:2,grantId:sid},{assetKey:key,expectedVersion:2,checkoutEnabled:true}]){
    assert.equal((await f.run(req({action:"publish_listing",items:[item]}))).status,400);
  }
});
test("malformed publication ACK fails closed before COMMIT",async()=>{
  const f=fixture({ack:[{assetKey:key,version:3,state:"listed",productId:sid,ownerSubject:"private"}]});
  assert.equal((await f.run(req({action:"publish_listing",items:[{assetKey:key,expectedVersion:2}]}))).status,503);
  assert.equal(f.calls.at(-1)[0],"ROLLBACK");
});
test("management backend envelope and origin gate preserve server authorization",async()=>{
  const f=fixture({admin:true});
  const request=origin=>new Request("https://fixture.invalid",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer synthetic",origin},body:JSON.stringify({action:"publish_listing",items:[{assetKey:key,expectedVersion:2}]})});
  assert.equal((await f.run(request("https://bad.fixture.invalid"))).status,403);assert.equal(f.calls.length,0);
  const r=await f.run(request("https://admin.fixture.invalid"));
  assert.equal(r.headers.get("access-control-allow-origin"),"https://admin.fixture.invalid");assert.equal((await r.json()).success,true);
  const denied=fixture({admin:true,deny:true});assert.equal((await denied.run(request("https://admin.fixture.invalid"))).status,403);
});
