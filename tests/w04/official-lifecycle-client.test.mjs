import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialProductApi,officialManagementOperations} from "../../src/lib/w04OfficialProducts.ts";
const key="ton:nft:0:"+"a".repeat(64);
test("management panel action rules distinguish delisted from unavailable; Bot or held offers no write",()=>{
 for(const [state,operations] of [
  ["draft",["save","publish"]],["held",[]],["listed",["reprice","delist","renew"]],
  ["unavailable",["reprice","delist","renew"]],["delisted",["renew","relist"]]]){
  assert.deepEqual(officialManagementOperations({kind:"username",state}),operations);
  assert.deepEqual(officialManagementOperations({kind:"bot",state}),[]);
 }
});
test("client sends actual lifecycle operation and current CAS only, no grant/proof, no retry on unknown commit",async()=>{
 const calls=[];
 const api=createOfficialProductApi(async(action,items)=>{
  calls.push([action,items]);if(items[0].operation==="relist")throw Error("COMMIT_UNKNOWN_HOLD");
  return [{assetKey:key,version:8,state:"delisted"}];
 });
 const renew={assetKey:key,expectedVersion:7,operation:"renew"},relist={assetKey:key,expectedVersion:8,operation:"relist"};
 assert.equal((await api.changePublishedListing(renew))[0].version,8);
 await assert.rejects(api.changePublishedListing(relist),/COMMIT_UNKNOWN_HOLD/);
 assert.deepEqual(calls,[["change_published_listing",[renew]],["change_published_listing",[relist]]]);
});
