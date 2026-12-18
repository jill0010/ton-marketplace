import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {adminNftCors, adminNftOriginAllowed, adminNftPublishable} from "../supabase/functions/_shared/admin-nft-upload-policy.ts";
import {resolveLiveTextCollectible,telemintItemIndex} from "../supabase/functions/_shared/admin-live-collectible.ts";
const nft={type:"username",verified_on_chain:true,address:"0:"+"a".repeat(64),collection_address:"0:"+"b".repeat(64),item_index:"123",image_url:null,source:"tonapi_or_toncenter_index"};
test("only approved exact origins; unknown origin rejected, no-origin cron supported",()=>{
 for(const origin of ["https://freegment.com","https://ton-marketplace-cvj.pages.dev"]){
  assert.equal(adminNftOriginAllowed(origin),true);
  assert.equal(new Headers(adminNftCors(origin)).get("Access-Control-Allow-Origin"),origin);
 }
 for(const origin of ["https://freegment.com.evil.test","http://freegment.com","null","https://evil.test"]){
  assert.equal(adminNftOriginAllowed(origin),false);
  assert.equal(new Headers(adminNftCors(origin)).get("Access-Control-Allow-Origin"),null);
 }
 assert.equal(adminNftOriginAllowed(null),true);
 assert.equal(new Headers(adminNftCors(null,", x-index-cron-secret")).get("Access-Control-Allow-Origin"),null);
 assert.match(new Headers(adminNftCors(null,", x-index-cron-secret")).get("Access-Control-Allow-Headers"),/x-index-cron-secret/);
});
test("verified username and phone number do not need images; fail closed on incomplete chain evidence",()=>{
 assert.equal(adminNftPublishable(nft),true);
 assert.equal(adminNftPublishable({...nft,type:"phone_number"}),true);
 for(const patch of [{verified_on_chain:false},{address:null},{collection_address:null},{item_index:null},{item_index:"-1"},{address:"bad"}]) assert.equal(adminNftPublishable({...nft,...patch}),false);
});
test("gift handling remains unchanged; no image means no admission",()=>{
 assert.equal(adminNftPublishable({...nft,type:"gift"}),false);
 assert.equal(adminNftPublishable({...nft,type:"gift",source:"telegram_web",verified_on_chain:false,address:null,image_url:"https://example.test/gift.png"}),true);
 assert.equal(adminNftPublishable({...nft,type:"gift",verified_on_chain:false,image_url:"https://example.test/gift.png"}),false);
});
test("both root-only Edge routes use origin policies and original auth checks; frontend guards both writes",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 for(const name of ["admin-resolve-nft","telegram-nft-index-sync"]){
  const source=read("supabase/functions/"+name+"/index.ts");
  assert.ok(source.includes("adminNftOriginAllowed(origin)"));
  assert.ok(source.includes("legacyRootAccess("));
  assert.ok(source.includes("ADMIN_ONLY"));
 }
 const resolver=read("supabase/functions/admin-resolve-nft/index.ts");
 const named=resolver.slice(resolver.indexOf('if (parsed.kind === "username" || parsed.kind === "phone_number")'),resolver.indexOf("const chain = await readTonNft(parsed.value"));
 assert.ok(named.includes("resolveLiveTextCollectible("));
 assert.ok(!named.includes("telegram_nft_items"));
 assert.ok(!named.includes("IDENTIFIER_INDEX_REQUIRED"));
 assert.ok(named.includes("telegram_nft_collection_allowlist"));
 assert.ok(named.includes("image_url: null"));
 assert.ok(!named.includes("storeNftImage("));
 assert.ok(resolver.includes('await storeNftImage(service, page.image_url'));
 const page=read("src/pages/ProductAdminPage.tsx");
 assert.ok(page.includes("!adminNftPublishable(nft)"));
 assert.ok(page.includes("!adminNftPublishable(resolved)"));
 assert.ok(page.includes("resolvedIdentifier !== identifier.trim()"));
 assert.ok(page.includes('delivery_mode: "manual"'));
});

const collection = "0:" + "b".repeat(64);
const address = "0:" + "a".repeat(64);
const owner = "0:" + "c".repeat(64);
const otherCollection = "0:" + "d".repeat(64);
function publicFixture(index, patch={}) {
 return {address,collection_address:collection,owner_address:owner,index,init:true,content:{name:"@example_username"},...patch};
}
function mock(items, check) {
 return async (url,options)=>{
  const params=new URL(url);
  assert.equal(params.origin,"https://toncenter.com");
  assert.equal(params.pathname,"/api/v3/nft/items");
  assert.equal(params.searchParams.get("limit"),"2");
  assert.equal(options.headers.Accept,"application/json");
  if(check)check(params.searchParams);
  return Response.json({nft_items:items});
 };
}
test("Telemint SHA256 index matches known chain index format and 256-bit precision",async()=>{
 assert.equal(await telemintItemIndex("abc"),BigInt("0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad").toString());
 assert.equal(await telemintItemIndex("88805739546"),"142514645272448513163140140759796825616171276244398737885442394942519550832");
 assert.equal(await telemintItemIndex("katrinakaif"),"11416669731326170498805948956308358529588743782559201526969275966235700");
});
test("username not present in a local DB resolves using exact official collection and full index",async()=>{
 const index=await telemintItemIndex("example_username");
 const result=await resolveLiveTextCollectible("username","@Example_Username",[collection],"",mock([publicFixture(index)],params=>{
  assert.equal(params.get("collection_address"),collection);
  assert.equal(params.get("index"),index);
 }));
 assert.equal(result.name,"@example_username");
 assert.equal(result.source,"ton_chain_live_identifier");
 assert.equal(result.address,address);
 assert.equal(result.item_index,index);
 assert.equal(result.owner_address,owner);
});
test("+888 number normalization, no image or local index",async()=>{
 const index=await telemintItemIndex("88812345678");
 const result=await resolveLiveTextCollectible("phone_number","+888 1234 5678",[collection],"",mock([publicFixture(index,{content:{name:"+888 1234 5678"}})],params=>assert.equal(params.get("index"),index)));
 assert.equal(result.name,"+88812345678");
 // Missing optional name/image does not undo deterministic official collection identity.
 assert.equal((await resolveLiveTextCollectible("phone_number","+88812345678",[collection],"",mock([publicFixture(index,{content:{}})]))).name,"+88812345678");
 await assert.rejects(resolveLiveTextCollectible("phone_number","+8881234567",[collection],"",mock([])),{code:"INVALID_IDENTIFIER"});
});
test("refuse contradictory chain records, fake collections, lossy indexes and invalid owners",async()=>{
 const index=await telemintItemIndex("example_username");
 for(const patch of [{index:"1"},{index:Number(index)},{collection_address:otherCollection},{init:false},{owner_address:"bad"},{owner_address:"0:"+"0".repeat(64)},{address:null},{content:{name:"@another_name"}}]){
  await assert.rejects(resolveLiveTextCollectible("username","@example_username",[collection],"",mock([publicFixture(index,patch)])),{code:"NFT_CHAIN_EVIDENCE_INVALID"});
 }
 await assert.rejects(resolveLiveTextCollectible("username","@example_username",[],"",mock([])),{code:"COLLECTION_ALLOWLIST_INVALID"});
});
test("not found, upstream fail and ambiguous results are different fail-closed paths",async()=>{
 const index=await telemintItemIndex("example_username");
 const invoke=(fetcher,collections=[collection])=>resolveLiveTextCollectible("username","@example_username",collections,"",fetcher);
 await assert.rejects(invoke(mock([])),{code:"NFT_IDENTIFIER_NOT_FOUND"});
 await assert.rejects(invoke(async()=>new Response("limited",{status:429})),{code:"NFT_CHAIN_PROVIDER_UNAVAILABLE"});
 await assert.rejects(invoke(async()=>Response.json({error:"no data"})),{code:"NFT_CHAIN_PROVIDER_UNAVAILABLE"});
 await assert.rejects(invoke(mock([publicFixture(index),publicFixture(index)])),{code:"NFT_IDENTIFIER_AMBIGUOUS"});
 await assert.rejects(invoke(async url=> {
  const c=new URL(url).searchParams.get("collection_address");
  return Response.json({nft_items:[publicFixture(index,{collection_address:c})]});
 },[collection,otherCollection]),{code:"NFT_IDENTIFIER_AMBIGUOUS"});
});
test("read-only collection and item getters resolve an NFT without any NFT index API",async()=>{
 const index=await telemintItemIndex("example_username");
 const calls=[];
 const decode=s=>({item:address,collection,owner})[s];
 const rpc=async(url,options)=>{
  assert.equal(url,"https://toncenter.com/api/v2/runGetMethod");
  const body=JSON.parse(options.body); calls.push(body.method);
  if(body.method==="get_nft_address_by_index"){
   assert.equal(body.address,collection);
   assert.deepEqual(body.stack,[["num",index]]);
   return Response.json({ok:true,result:{exit_code:0,stack:[["cell",{bytes:"item"}]]}});
  }
  assert.equal(body.address,address);
  return Response.json({ok:true,result:{exit_code:0,stack:[["num","-0x1"],["num","0x"+BigInt(index).toString(16)],["cell",{bytes:"collection"}],["slice",{bytes:"owner"}],["cell",{}]]}});
 };
 const result=await resolveLiveTextCollectible("username","@example_username",[collection],"",rpc,decode);
 assert.deepEqual(calls,["get_nft_address_by_index","get_nft_data"]);
 assert.equal(result.address,address);
 assert.equal(result.owner_address,owner);
 assert.equal(result.metadata.identity_method,"telemint_get_methods");
});
test("getter outage uses exact public API; contradictory successful getter never falls back",async()=>{
 const index=await telemintItemIndex("example_username");
 const decode=s=>({item:address,collection,owner})[s];
 const fallback=await resolveLiveTextCollectible("username","@example_username",[collection],"",async(url,options)=>{
  if(url.includes("runGetMethod")) return new Response("",{status:503});
  return mock([publicFixture(index)])(url,options);
 },decode);
 assert.equal(fallback.metadata.provider,"toncenter_v3");
 await assert.rejects(resolveLiveTextCollectible("username","@example_username",[collection],"",async(url,options)=>{
  assert.ok(url.includes("runGetMethod"));
  const body=JSON.parse(options.body);
  if(body.method==="get_nft_address_by_index")return Response.json({ok:true,result:{exit_code:0,stack:[["cell",{bytes:"item"}]]}});
  return Response.json({ok:true,result:{exit_code:0,stack:[["num","-1"],["num","1"],["cell",{bytes:"collection"}],["cell",{bytes:"owner"}],["cell",{}]]}});
 },decode),{code:"NFT_CHAIN_EVIDENCE_INVALID"});
});
