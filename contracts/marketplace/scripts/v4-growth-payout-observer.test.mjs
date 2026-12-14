import {test} from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,storeMessage} from "@ton/core";
import {growthPayoutMessageMatches,runGrowthPayoutVerify} from "./v4-growth-payout-observer.mjs";
const o={id:"00000000-0000-4000-8000-000000000001",source_wallet:"0:"+"1".repeat(64),recipient_wallet:"0:"+"2".repeat(64),amount_nano:"10000000000",prepared_at:"2026-12-14T00:00:00Z",verified:false,network_global_id:-239,memo:"v4-growth-payout:00000000-0000-4000-8000-000000000001"};
function cell({amount=o.amount_nano,memo=o.memo,source=o.source_wallet,bounced=false}={}){
 return beginCell().store(storeMessage({info:{type:"internal",ihrDisabled:true,bounce:false,bounced,src:Address.parseRaw(source),dest:Address.parseRaw(o.recipient_wallet),value:{coins:BigInt(amount)},ihrFee:0n,forwardFee:0n,createdLt:1n,createdAt:1797206401},body:beginCell().storeUint(0,32).storeStringTail(memo).endCell()})).endCell();
}
test("payout exact original message matching",()=>{
 assert.equal(growthPayoutMessageMatches(cell(),o),true);
 for(const mismatch of [{amount:"9999999999"},{memo:"other"},{source:o.recipient_wallet},{bounced:true}])assert.equal(growthPayoutMessageMatches(cell(mismatch),o),false);
 assert.equal(growthPayoutMessageMatches(cell(),{...o,network_global_id:-3}),false);
});
test("verifier fail-closed and no finalization from locator alone",async()=>{
 const env={V4_GROWTH_PAYOUT_VERIFY_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_GROWTH_PAYOUT_PROOF_TOKEN:"x".repeat(64),V4_GROWTH_PAYOUT_SOURCE:o.source_wallet,V4_GROWTH_LITE_BINARY:"/lite",V4_GROWTH_LITE_CONFIG:"/mainnet.json"};
 const transactionHash="a".repeat(64),calls=[];
 const fetcher=async(url,options)=>{calls.push(url);assert.equal(JSON.parse(options.body).p_token,env.V4_GROWTH_PAYOUT_PROOF_TOKEN);return {ok:true,json:async()=>url.endsWith("_intent")?o:true}};
 await assert.rejects(runGrowthPayoutVerify({env:{},id:o.id,transactionHash,fetcher}));
 assert.equal(calls.length,0);
 await assert.rejects(runGrowthPayoutVerify({env,id:o.id,transactionHash,fetcher,verify:async()=>{throw Error("invalid proof")}}));
 assert.equal(calls.length,1);
 const proof={p_id:o.id,p_source:o.source_wallet,p_recipient:o.recipient_wallet,p_amount:o.amount_nano,p_recipient_tx:transactionHash};
 await assert.rejects(runGrowthPayoutVerify({env,id:o.id,transactionHash,fetcher,verify:async()=>({...proof,p_amount:"1"})}));
 assert.equal(calls.length,2);
 const res=await runGrowthPayoutVerify({env,id:o.id,transactionHash,fetcher,verify:async()=>proof});
 assert.equal(res.verified,true);assert.equal(res.mayBroadcast,false);assert.equal(calls.length,4);
});

test("already verified receipt cannot be replaced by another locator",async()=>{
 const env={V4_GROWTH_PAYOUT_VERIFY_ENABLED:"true",SUPABASE_URL:"https://example.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"fixture",V4_GROWTH_PAYOUT_PROOF_TOKEN:"x".repeat(64),V4_GROWTH_PAYOUT_SOURCE:o.source_wallet,V4_GROWTH_LITE_BINARY:"/lite",V4_GROWTH_LITE_CONFIG:"/mainnet.json"};
 const transactionHash="a".repeat(64),fetcher=async()=>({ok:true,json:async()=>({...o,verified:true,recipient_tx_hash:transactionHash})});
 const verify=async()=>{throw Error("should not rerun proof")};
 await assert.rejects(runGrowthPayoutVerify({env,id:o.id,transactionHash:"b".repeat(64),fetcher,verify}),/another receipt/);
 assert.equal((await runGrowthPayoutVerify({env,id:o.id,transactionHash,fetcher,verify})).alreadyVerified,true);
});
