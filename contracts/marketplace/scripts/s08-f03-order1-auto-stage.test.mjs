import test from "node:test";
import assert from "node:assert/strict";
import {Address} from "@ton/core";
import {validateOrder1Pins} from "./s08-f03-order1-auto-stage.mjs";
const pins={
 networkGlobalId:-3,orderId:"1",
 marketplace:Address.parse("kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM").toRawString(),
 vault:"0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd",
 owner:"0:"+"11".repeat(32),verifier:"0:"+"22".repeat(32),
 fundingSource:"0:"+"33".repeat(32),expectedCodeHash:"1f2851e1d85df82c10dc6a7f35f6c21196c8d40ff76e28ec376aa7db8d7c6c75",
 binary:"/opt/ton-lite-client/lite-client",
 config:"/opt/ton-lite-client/testnet-global.config.json"
};
test("only operator-pinned exact Order 1 testnet identity can initiate four-role evidence staging",()=>{
 assert.equal(validateOrder1Pins(pins),pins);
 for(const changed of [
  {networkGlobalId:-239},{orderId:"2"},{vault:"0:"+"ff".repeat(32)},
  {marketplace:"0:"+"aa".repeat(32)},{owner:null},{expectedCodeHash:""},
  {binary:"./lite-client"},{config:"../testnet.json"}]){
  assert.throws(()=>validateOrder1Pins({...pins,...changed}),/Exact local operator-owned/);
 }
});
