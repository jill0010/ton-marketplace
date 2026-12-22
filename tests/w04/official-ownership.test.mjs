import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialOwnershipReader,createOfficialProofRepository,refreshOfficialOwnership,refreshPublishedOwnership} from "../../supabase/functions/_shared/w04-official-ownership.mjs";
import {telemintItemIndex} from "../../supabase/functions/_shared/admin-live-collectible.ts";
const id="11111111-1111-4111-8111-111111111111";
const item="0:"+"1".repeat(64),collection="0:"+"2".repeat(64),owner="0:"+"3".repeat(64);
const nft={assetKey:"ton:nft:"+item,grantId:id,verificationId:id,attemptId:id,kind:"username",publicHandle:null,ownerSubject:owner,collectionAddress:collection,identifier:"testname"};
const cell=x=>["cell",{bytes:x}],num=x=>["num",x];
function chain({index,failAt=0,wrongOwner=false,wrongReverse=false,wrongCollection=false,uninitialized=false,wrongSecond=false,giftMismatch={},delay=0}){
  let calls=[],lastRead=0;
  const fetcher=async (url,options)=>{
    assert.equal(options.redirect,"error");
    if(url.startsWith("https://toncenter.com/api/v3/nft/items?")){
      assert.equal(new URL(url).searchParams.get("address"),item);calls.push({method:"metadata"});
      return {ok:true,json:async()=>({nft_items:[{address:item,collection_address:collection,owner_address:owner,index,init:true,content:{name:"Plush Pepe #123"},...giftMismatch}]})};
    }
    assert.equal(url,"https://toncenter.com/api/v2/runGetMethod");
    const q=JSON.parse(options.body);calls.push(q);
    if(failAt===calls.length)return {ok:false};
    const stack=q.method==="get_nft_data"?
      [num(uninitialized?"0":"-1"),num(index),cell(wrongCollection?item:collection),cell(wrongOwner||wrongSecond&&calls.length===3?item:owner),cell("content")]:
      [cell(wrongReverse?owner:item)];
    return {ok:true,json:async()=>{if(delay)await new Promise(r=>setTimeout(r,delay));lastRead=Date.now();return {ok:true,result:{exit_code:0,stack}};}};
  };
  return {observe:createOfficialOwnershipReader({decodeAddress:x=>x,fetcher}),calls,lastRead:()=>lastRead};
}
test("direct initialized NFT, exact Telemint identifier, reverse membership and owner recheck",async()=>{
  for(const scope of [nft,{...nft,kind:"phone_number",identifier:"88812345678"},{...nft,kind:"gift",identifier:null}]){
    const f=chain({index:scope.identifier?await telemintItemIndex(scope.identifier):"123"});
    const evidence=await f.observe(scope);assert.equal(evidence.scope,scope);
    assert.equal(evidence.source,"ton_chain_direct");assert.equal(f.calls.length,scope.kind==="gift"?4:3);
    if(scope.kind==="gift")assert.deepEqual([evidence.giftSlug,evidence.giftTitle],["plushpepe-123","Plush Pepe #123"]);
    assert.equal(f.calls[1].address,collection);assert.equal(f.calls[1].method,"get_nft_address_by_index");
  }
});
test("chain mismatches/outage never fall back to public cache or metadata",async()=>{
  const index=await telemintItemIndex(nft.identifier);
  for(const opts of [{wrongOwner:true},{wrongCollection:true},{wrongReverse:true},{uninitialized:true},{wrongSecond:true},{failAt:1},{index:"123"}]){
    const f=chain({index,...opts});await assert.rejects(f.observe(nft),/W04_OWNERSHIP_HOLD/);assert.ok(f.calls.length<=3);
  }
});
test("successful proof timestamps the completed final observation, not pre-read time",async()=>{
 const f=chain({index:await telemintItemIndex(nft.identifier),delay:5});
 const e=await f.observe(nft);assert.ok(Date.parse(e.observedAt)>=f.lastRead());assert.equal(f.calls.length,3);
});
test("gift presentation must match exact verified NFT and canonical official name",async()=>{
  for(const giftMismatch of [{address:owner},{collection_address:owner},{owner_address:item},{index:"124"},{init:false},{content:{name:"https://evil.invalid"}},{content:{}}]){
    const f=chain({index:"123",giftMismatch});await assert.rejects(f.observe({...nft,kind:"gift",identifier:null}),/HOLD/);
  }
});
const peer={assetKey:"telegram:chat:-300001",grantId:id,verificationId:id,attemptId:id,kind:"channel",publicHandle:"@publicpeer",ownerSubject:"300009",collectionAddress:null,identifier:null};
function telegram({type="channel",creator="creator",bot="administrator",wrongHandle=false,wrongBot=false}={}){
  let calls=[];
  const observe=createOfficialOwnershipReader({observerBotToken:"100:fixture",observerBotId:100,fetcher:async(url,opts)=>{
    const method=url.split("/").at(-1),q=JSON.parse(opts.body);calls.push(method);
    assert.equal(opts.redirect,"error");
    const result=method==="getMe"?{id:wrongBot?101:100,is_bot:true}:method==="getChat"?
      {id:-300001,type,username:wrongHandle?"changed":"publicpeer"}:
      {user:{id:q.user_id},status:q.user_id===100?bot:creator};
    return {ok:true,json:async()=>({ok:true,result})};
  }});
  return {observe,calls};
}
test("channel/group creator with exact ID, handle, type and trusted observer; bot unsupported",async()=>{
  for(const [scope,type] of [[peer,"channel"],[{...peer,kind:"group"},"supergroup"]]){
    const f=telegram({type});assert.equal((await f.observe(scope)).source,"telegram_creator");assert.equal(f.calls.length,5);
  }
  for(const opts of [{creator:"administrator"},{bot:"member"},{wrongHandle:true},{wrongBot:true},{type:"supergroup"}]){
    await assert.rejects(telegram(opts).observe(peer),/W04_OWNERSHIP_HOLD/);
  }
  const f=telegram();await assert.rejects(f.observe({...peer,assetKey:"telegram:user:300003",kind:"bot"}),/W04_OWNERSHIP_HOLD/);assert.equal(f.calls.length,0);
});
test("trusted scope and observer only; failed verification cannot record",async()=>{
  const records=[],repo={scope:async()=>nft,record:async x=>{records.push(x);return true}};
  const index=await telemintItemIndex(nft.identifier);
  await assert.rejects(refreshOfficialOwnership(nft.assetKey,{repository:repo,observe:chain({index,wrongOwner:true}).observe}),/HOLD/);
  assert.equal(records.length,0);
  assert.deepEqual(await refreshOfficialOwnership(nft.assetKey,{repository:repo,observe:chain({index}).observe}),{assetKey:nft.assetKey,verified:true});
  assert.equal(records.length,1);
});
test("proof pool identity gate and unknown COMMIT HOLD without retry",async()=>{
  for(const [allowed,commit] of [[false,"COMMIT"],[true,"ROLLBACK"],[true,"COMMIT"]]){
    const calls=[],releases=[];
    const repo=createOfficialProofRepository({pool:{connect:async()=>({query:async(sql)=>{
      calls.push(sql);
      if(sql.includes("FROM pg_catalog.pg_roles"))return{rows:[{value:allowed}]};
      if(sql.includes("proof_scope("))return{rows:[{value:nft}]};
      if(sql==="COMMIT")return {command:commit};return {};
    },release:x=>releases.push(x)})}});
    if(allowed&&commit==="COMMIT")assert.deepEqual(await repo.scope(nft.assetKey),nft);
    else await assert.rejects(repo.scope(nft.assetKey),/HOLD/);
    assert.equal(calls.filter(x=>x==="COMMIT").length,allowed?1:0);
    assert.deepEqual(releases,[allowed&&commit!=="COMMIT"]);
  }
});


test("published operation dispatch uses trusted scope and exact provider writer; no fallback",async()=>{
 const index=await telemintItemIndex(nft.identifier);
 for(const [operation,route] of [["renew","published"],["relist","published"],["reprice","published"],["reprice","initial"]]){
  const item={assetKey:nft.assetKey,expectedVersion:7,operation},calls=[];
  const repo={publishedOperationScope:async(...args)=>{calls.push(args);return {route,scope:nft}},
   record:async x=>{calls.push(["initial",x.scope]);return true},recordPublished:async x=>{calls.push(["published",x.scope]);return true}};
  assert.deepEqual(await refreshPublishedOwnership(item,{repository:repo,observe:chain({index}).observe}),{...item,verified:true});
  assert.deepEqual(calls,[[item.assetKey,7,operation],[route,nft]]);
 }
 const item={assetKey:nft.assetKey,expectedVersion:7,operation:"renew"};
 for(const result of [{route:"initial",scope:nft},{route:"published",scope:{...nft,assetKey:peer.assetKey}}, {route:"bad",scope:nft}]){
  await assert.rejects(refreshPublishedOwnership(item,{repository:{publishedOperationScope:async()=>result,record:()=>assert.fail(),recordPublished:()=>assert.fail()},observe:()=>assert.fail()}),/HOLD/);
 }
 let calls=0;const repo={publishedOperationScope:async()=>({route:"published",scope:nft}),record:()=>assert.fail(),recordPublished:async()=>{calls++;return false}};
 await assert.rejects(refreshPublishedOwnership(item,{repository:repo,observe:chain({index,wrongOwner:true}).observe}),/HOLD/);
 assert.equal(calls,0);
 await assert.rejects(refreshPublishedOwnership(item,{repository:repo,observe:chain({index}).observe}),/HOLD/);
 assert.equal(calls,1);
});
test("published proof repository uses only typed SQL parameters and dedicated proof principal",async()=>{
 const calls=[],releases=[];
 const repo=createOfficialProofRepository({pool:{connect:async()=>({query:async(sql,params=[])=>{
  calls.push([sql,params]);
  if(sql.includes("FROM pg_catalog.pg_roles"))return {rows:[{value:true}]};
  if(sql.includes("published_operation_proof_scope"))return {rows:[{value:{route:"published",scope:nft}}]};
  if(sql.includes("record_published_ownership"))return {rows:[{value:true}]};
  if(sql==="COMMIT")return {command:"COMMIT"};return {};
 },release:d=>releases.push(d)})}});
 const item={assetKey:nft.assetKey,expectedVersion:3,operation:"relist"};
 assert.deepEqual(await refreshPublishedOwnership(item,{repository:repo,observe:chain({index:await telemintItemIndex(nft.identifier)}).observe}),{...item,verified:true});
 assert.deepEqual(calls.find(([q])=>q.includes("published_operation_proof_scope"))[1],[nft.assetKey,3,"relist"]);
 assert.equal(JSON.parse(calls.find(([q])=>q.includes("record_published_ownership"))[1][0]).scope.assetKey,nft.assetKey);
 assert.equal(calls.filter(([q])=>q==="SET LOCAL ROLE w04_official_proof_caller").length,2);
 assert.deepEqual(releases,[false,false]);
});
