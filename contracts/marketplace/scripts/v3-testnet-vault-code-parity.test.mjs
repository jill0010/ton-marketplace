import assert from "node:assert/strict";
import {test} from "node:test";
import {beginCell} from "@ton/core";
import {assertTestnetVaultCodeMatchesTestedBuild,TESTED_VAULT_CODE_HASH,FAILED_LIVE_VAULT_CODE_HASH} from "./v3-testnet-vault-code-parity.mjs";

const vault="0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd";
const fixture=beginCell().storeUint(9,8).endCell().toBoc().toString("base64");
const fixtureHash=beginCell().storeUint(9,8).endCell().hash().toString("hex");
const response=(body,ok=true)=>({ok,status:ok?200:503,json:async()=>body});
test("S08-05 fail closed on different deployed Vault code before wallet access",async()=>{
 let requests=0;
 const fetcher=async url=>{requests++;assert.match(url,/testnet\.toncenter\.com/);return response({ok:true,result:{state:"active",code:fixture}})};
 await assert.rejects(()=>assertTestnetVaultCodeMatchesTestedBuild(vault,{fetcher,expected:TESTED_VAULT_CODE_HASH}),/VAULT_CODE_MISMATCH/);
 assert.equal(requests,1);
});
test("S08-05 accept only exact locally expected tested executable code",async()=>{
 const fetcher=async()=>response({ok:true,result:{state:"active",code:fixture}});
 const result=await assertTestnetVaultCodeMatchesTestedBuild(vault,{fetcher,expected:fixtureHash});
 assert.equal(result.codeHash,fixtureHash);
 assert.notEqual(TESTED_VAULT_CODE_HASH,FAILED_LIVE_VAULT_CODE_HASH);
});
test("S08-05 fail closed on RPC, absent code and malformed BOC",async()=>{
 await assert.rejects(()=>assertTestnetVaultCodeMatchesTestedBuild(vault,{fetcher:async()=>response({},false)}),/HTTP 503/);
 await assert.rejects(()=>assertTestnetVaultCodeMatchesTestedBuild(vault,{fetcher:async()=>response({ok:true,result:{state:"active"}})}),/code unavailable/);
 await assert.rejects(()=>assertTestnetVaultCodeMatchesTestedBuild(vault,{fetcher:async()=>response({ok:true,result:{state:"active",code:"x"}})}),/Invalid testnet Vault code BOC/);
});
