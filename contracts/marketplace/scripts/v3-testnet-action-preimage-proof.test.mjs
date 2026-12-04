import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,loadMessage,storeMessage,storeTransaction} from "@ton/core";
import {verifyAuthenticatedRefundActionPreimage} from "./v3-testnet-action-preimage-proof.mjs";
const vault="0:"+"11".repeat(32),buyer="0:"+"22".repeat(32);
const body=beginCell().storeUint(0x72730506,32).storeUint(1,64).storeUint(1,64).storeUint(1,64).storeCoins(200000000n).endCell();
const msg={info:{type:"internal",ihrDisabled:true,bounce:true,bounced:false,
 src:Address.parse(vault),dest:Address.parse(buyer),value:{coins:200000000n},
 ihrFee:0n,forwardFee:0n,createdLt:0n,createdAt:0},body};
const template=beginCell().store(storeMessage(msg)).endCell();
const empty=beginCell().endCell();
const list=(m=template,mode=1,prev=empty)=>beginCell()
 .storeRef(prev).storeUint(0x0ec3c86d,32).storeUint(mode,8).storeRef(m).endCell();
const MessageValue={serialize:(v,b)=>b.storeRef(beginCell().store(storeMessage(v))),parse:s=>loadMessage(s.loadRef().beginParse())};
function dispatchTx(actionHash,actions=1,messages=1){
 const outs=Dictionary.empty(Dictionary.Keys.Uint(15),MessageValue);outs.set(0,msg);
 return beginCell().store(storeTransaction({
  address:BigInt("0x"+vault.slice(2)),lt:123n,prevTransactionHash:0n,prevTransactionLt:0n,
  now:1796100000,outMessagesCount:outs.size,oldStatus:"active",endStatus:"active",
  inMessage:undefined,outMessages:outs,totalFees:{coins:0n},
  stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32)},
  description:{type:"generic",creditFirst:false,
   storagePhase:{storageFeesCollected:0n,storageFeesDue:null,statusChange:"unchanged"},
   computePhase:{type:"skipped",reason:"no-state"},
   actionPhase:{success:true,valid:true,noFunds:false,statusChange:"unchanged",
    resultCode:0,totalActions:actions,specActions:0,skippedActions:0,
    messagesCreated:messages,actionListHash:BigInt("0x"+actionHash),
    totalMessageSize:{cells:1n,bits:80n}},
   aborted:false,destroyed:false}
 })).endCell();
}
const root=list();
const tx=dispatchTx(root.hash().toString("hex"));
const wrappedTemplate=beginCell().storeRef(template).endCell();
const args={dispatchTransactionCell:tx,actionListBoc:root.toBoc(),
 storedTemplateHash:wrappedTemplate.hash().toString("hex"),buyer,amountNano:"200000000",
 receiptBodyHash:body.hash().toString("hex")};
test("exact c5 preimage and committed action list bind the Vault template but do not authorize signing",()=>{
 const v=verifyAuthenticatedRefundActionPreimage(args);
 assert.equal(v.actionListPreimageVerified,true);
 assert.equal(v.templateActionBindingVerified,true);
 assert.equal(v.tolkOutMessageWrapperBindingVerified,true);
 assert.equal(v.c5MessageCellHash,template.hash().toString("hex"));
 assert.equal(v.reconstructedOutMessageCellHash,wrappedTemplate.hash().toString("hex"));
 assert.equal(v.exactOneSendActionVerified,true);
 assert.equal(v.maySign,false);
 assert.equal(v.mayBroadcast,false);
});
test("rejects c5 whose authentic action hash is different",()=>{
 assert.throws(()=>verifyAuthenticatedRefundActionPreimage({...args,actionListBoc:list(template,0).toBoc()}),/does not match finalized/);
});
test("rejects wrong template and wrong refund identity despite matching transaction c5 hash",()=>{
 for(const bad of [{storedTemplateHash:"aa".repeat(32)},
  {buyer:"0:"+"33".repeat(32)},{amountNano:"200000001"},
  {receiptBodyHash:"bb".repeat(32)}])
  assert.throws(()=>verifyAuthenticatedRefundActionPreimage({...args,...bad}));
});
test("rejects unsupported mode, extra action and inconsistent action phase",()=>{
 const modified=list(template,2),extra=list(template,1,root);
 for(const forged of [modified,extra]){
  const other={...args,actionListBoc:forged.toBoc(),dispatchTransactionCell:dispatchTx(forged.hash().toString("hex"))};
  assert.throws(()=>verifyAuthenticatedRefundActionPreimage(other));
 }
 assert.throws(()=>verifyAuthenticatedRefundActionPreimage({...args,dispatchTransactionCell:dispatchTx(root.hash().toString("hex"),2,1)}),/exactly one/);
 assert.throws(()=>verifyAuthenticatedRefundActionPreimage({...args,dispatchTransactionCell:dispatchTx(root.hash().toString("hex"),1,0)}),/exactly one/);
});
test("rejects empty or malformed historical c5 evidence",()=>{
 for(const actionListBoc of [Buffer.alloc(0),Buffer.from("not boc")])
  assert.throws(()=>verifyAuthenticatedRefundActionPreimage({...args,actionListBoc}));
});

test("rejects raw c5 message hash used as the stored OutMessage.toCell hash",()=>{
 assert.throws(()=>verifyAuthenticatedRefundActionPreimage({...args,
  storedTemplateHash:template.hash().toString("hex")}),/wrapped as Tolk OutMessage/);
});
test("rejects a different wrapper even if the c5 transaction commitment matches",()=>{
 const other=beginCell().storeBit(true).storeRef(template).endCell();
 assert.throws(()=>verifyAuthenticatedRefundActionPreimage({...args,
  storedTemplateHash:other.hash().toString("hex")}),/wrapped as Tolk OutMessage/);
});
