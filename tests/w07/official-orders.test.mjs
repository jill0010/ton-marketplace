import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,storeTransaction} from "@ton/core";
import {prepareOrder,reconcileEvidence} from "../../supabase/functions/_shared/w07-official-orders.ts";
const addr=x=>"0:"+x.repeat(64), oid="aaaaaaaa-aaaa-4aaa-8aaa-111111111111";
const buyer={userId:"bbbbbbbb-bbbb-4bbb-8bbb-222222222222",walletAddress:addr("1")};
const product={productId:"cccccccc-cccc-4ccc-8ccc-333333333333",state:"listed",version:4,kind:"gift",priceMode:"fixed_gram",priceUnits:"2000000001"};
const sources=["fixture-a","fixture-b"];
function proof({memo="W07:"+oid,opcode=0,bounced=false,aborted=false,vm=true,action=true,credit=2000000001n,account="2"}={}){
  const body=beginCell().storeUint(opcode,32).storeBuffer(Buffer.from(memo)).endCell();
  const info={type:"internal",src:Address.parse(addr("1")),dest:Address.parse(addr("2")),ihrDisabled:true,bounce:false,bounced,
    value:{coins:2000000001n},ihrFee:0n,forwardFee:0n,createdLt:10n,createdAt:990};
  const tx={address:BigInt("0x"+account.repeat(64)),lt:12n,prevTransactionHash:0n,prevTransactionLt:1n,now:1000,
    outMessagesCount:0,oldStatus:"active",endStatus:"active",inMessage:{info,body},outMessages:Dictionary.empty(),
    totalFees:{coins:1n},stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32,1)},
    description:{type:"generic",creditFirst:true,aborted,destroyed:false,creditPhase:{credit:{coins:credit}},
      computePhase:{type:"vm",success:vm,messageStateUsed:false,accountActivated:false,gasFees:1n,gasUsed:1n,gasLimit:1n,mode:0,
        exitCode:0,vmSteps:1,vmInitStateHash:0n,vmFinalStateHash:0n},
      actionPhase:{success:action,valid:true,noFunds:false,statusChange:"unchanged",resultCode:0,totalActions:0,specActions:0,
        skippedActions:0,messagesCreated:0,actionListHash:0n,totalMessageSize:{cells:0n,bits:0n}}}};
  const cell=beginCell().store(storeTransaction(tx)).endCell();
  return {network:-239,source:sources[0],masterchain:80,tip:82,blockHash:"d".repeat(64),txHash:cell.hash().toString("hex"),boc:cell.toBoc().toString("base64")};
}
function verify(p,change={}){return reconcileEvidence(p,{...p,source:sources[1],...change},sources)}
test("authenticated buyer binding and W06 snapshot, no route or recipient override",()=>{
 const q=prepareOrder(buyer,buyer,oid,5,{...product,receiver:"unsafe"},990,1050,null,null);
 assert.equal(q.values.length,15);assert.equal(q.values[6],"2000000001");assert.ok(!q.values.includes("unsafe"));
 for(const bad of [{...buyer,userId:oid},{...buyer,walletAddress:addr("3")}])
   assert.throws(()=>prepareOrder(buyer,bad,oid,5,product,990,1050,null,null));
 assert.throws(()=>prepareOrder(buyer,buyer,oid,5,{...product,kind:"bot"},990,1050,null,null));
});
test("serialized receiving transaction binds exact native value, account, memo and event",()=>{
 const p=proof(), result=verify(p); assert.equal(result.queue,"reconcile");
 assert.deepEqual(result.values,[oid,p.txHash,p.blockHash,80,1000,addr("1"),addr("2"),"2000000001",true]);
});
test("failed, aborted, bounced and incomplete credit cannot settle",()=>{
 for(const opts of [{bounced:true},{aborted:true},{vm:false},{action:false},{credit:1n}]){
   const q=verify(proof(opts));assert.equal(q.queue,"reconcile");assert.equal(q.values[8],false);
 }
});
test("reject jetton opcode, malformed reference, wrong account, network and hash",()=>{
 for(const opts of [{opcode:0x7362d09c},{memo:"W07:"+oid+" "},{memo:"BAD:"+oid},{account:"3"}])
   assert.equal(verify(proof(opts)).queue,"evidence_review");
 for(const change of [{network:-3},{txHash:"a".repeat(64)},{boc:"bad"}])
   assert.equal(verify(proof(),change).queue,"evidence_review");
});
test("two matched observations with mature masterchain references required",()=>{
 const p=proof();
 assert.equal(verify(p,{tip:81}).queue,"await_finality");
 for(const mismatch of [{source:sources[0]},{blockHash:"c".repeat(64)},{masterchain:79}])
   assert.equal(verify(p,mismatch).queue,"provider_review");
});
