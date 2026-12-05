import test from "node:test";
import assert from "node:assert/strict";
import {Address,Cell,beginCell} from "@ton/core";
import {verifyMainnetOrderVaultBinding} from "../supabase/functions/_shared/marketplace-v3-mainnet-vault-binding.mjs";

const marketplace="0:"+"11".repeat(32);
const vaultA="0:"+"22".repeat(32);
const vaultB="0:"+"33".repeat(32);
const apiKey="test-only-mainnet-readonly-key";
const boc=address=>beginCell().storeAddress(Address.parse(address)).endCell().toBoc().toString("base64");
const decodeAddress=encoded=>{
 const slice=Cell.fromBase64(encoded).beginParse();
 const address=slice.loadAddress();
 if(!address||slice.remainingBits!==0||slice.remainingRefs!==0)
  throw Error("Invalid Vault slice");
 return address.toRawString().toLowerCase();
};
function getterResult(address,kind="slice",wrapped=false){
 const stack=kind==="tuple"?[["tvm.Slice",{bytes:boc(address)}]]:
  [{type:"slice",value:boc(address)}];
 const payload={exit_code:0,stack};
 return wrapped?{ok:true,result:payload}:payload;
}
function fakeFetch(payload,calls){
 return async(url,options)=>{
  calls.push({url,options});
  return {ok:true,json:async()=>payload};
 };
}
test("S09 settlement mirror accepts independently bound Vaults for two different mainnet orders",async()=>{
 const calls=[];
 for(const [orderId,vault,wrapped,kind] of [
  ["2",vaultA,false,"slice"],["3",vaultB,true,"tuple"]
 ]){
  const result=await verifyMainnetOrderVaultBinding({
   marketplace,orderId,vault,apiKey,decodeAddress,
   fetcher:fakeFetch(getterResult(vault,kind,wrapped),calls)
  });
  assert.equal(result.orderId,orderId);
  assert.equal(result.vault,vault);
  assert.equal(result.matched,true);
  assert.equal(result.masterchainFinalized,false);
  assert.equal(result.maySign,false);
  assert.equal(result.mayBroadcast,false);
 }
 assert.equal(calls.length,2);
 for(let i=0;i<calls.length;i++){
  assert.equal(calls[i].url,"https://toncenter.com/api/v3/runGetMethod");
  assert.equal(calls[i].options.redirect,"error");
  assert.equal(calls[i].options.method,"POST");
  assert.equal(calls[i].options.headers["X-API-Key"],apiKey);
  assert.deepEqual(JSON.parse(calls[i].options.body),{
   address:marketplace,method:"marketplaceReserveVaultV3",
   stack:[{type:"num",value:String(i+2)}]
  });
 }
});
test("S09 settlement progress never trusts a Vault from another order or invalid response",async()=>{
 const request={marketplace,orderId:"2",vault:vaultA,apiKey,decodeAddress};
 const verify=(payload)=>verifyMainnetOrderVaultBinding({
  ...request,fetcher:fakeFetch(payload,[])
 });
 await assert.rejects(verify(getterResult(vaultB)),/differs/);
 await assert.rejects(verify({exit_code:7,stack:[{type:"slice",value:boc(vaultA)}]}),/invalid stack/);
 await assert.rejects(verify({exit_code:0,stack:[{type:"null",value:null}]}),/invalid address/);
 await assert.rejects(verify({ok:false,result:getterResult(vaultA)}),/failed/);
 await assert.rejects(verify({exit_code:0,stack:[{type:"slice",value:"not base64!"}]}),/invalid address/);
 await assert.rejects(verifyMainnetOrderVaultBinding({
  ...request,fetcher:async()=>({ok:false})
 }),/unavailable/);
 await assert.rejects(verifyMainnetOrderVaultBinding({
  ...request,orderId:"18446744073709551616",fetcher:async()=>{throw Error("should not fetch")}
 }),/Pinned/);
 await assert.rejects(verifyMainnetOrderVaultBinding({
  ...request,orderId:"0",fetcher:async()=>{throw Error("should not fetch")}
 }),/Pinned/);
});
