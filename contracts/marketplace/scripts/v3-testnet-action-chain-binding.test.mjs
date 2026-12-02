import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,loadMessage,storeMessage,storeMessageRelaxed,storeTransaction} from "@ton/core";
import {verifyRefundActionToChainBinding} from "./v3-testnet-action-preimage-proof.mjs";

const vault="0:"+"11".repeat(32),buyer="0:"+"22".repeat(32);
const amountNano="200000000";
const body=beginCell().storeUint(0x72730506,32).storeUint(1,64).storeUint(1,64).storeUint(1,64).storeCoins(BigInt(amountNano)).endCell();
// Pre-send Tolk MessageRelaxed and the actual full on-chain Message
// deliberately have different hashes (source/time/fees were populated).
const pre={info:{type:"internal",ihrDisabled:true,bounce:false,bounced:false,
 src:null,dest:Address.parse(buyer),value:{coins:BigInt(amountNano)},
 ihrFee:0n,forwardFee:0n,createdLt:0n,createdAt:0},body};
const finalMsg={info:{...pre.info,src:Address.parse(vault),createdLt:14n,createdAt:1796100000},body};
const preCell=beginCell().store(storeMessageRelaxed(pre)).endCell();
const wrapped=beginCell().storeRef(preCell).endCell();
const empty=beginCell().endCell();
const list=beginCell().storeRef(empty).storeUint(0x0ec3c86d,32).storeUint(1,8).storeRef(preCell).endCell();
const MessageValue={serialize:(m,b)=>b.storeRef(beginCell().store(storeMessage(m))),parse:s=>loadMessage(s.loadRef().beginParse())};
const storage={storageFeesCollected:0n,storageFeesDue:null,statusChange:"unchanged"};
const phase={type:"generic",creditFirst:false,storagePhase:storage,
 computePhase:{type:"skipped",reason:"no-state"},aborted:false,destroyed:false};
const action={success:true,valid:true,noFunds:false,statusChange:"unchanged",
 resultCode:0,totalActions:1,specActions:0,skippedActions:0,messagesCreated:1,
 actionListHash:BigInt("0x"+list.hash().toString("hex")),
 totalMessageSize:{cells:1n,bits:80n}};
function tx(address,lt,inMessage,outMessage,commit=action.actionListHash){
 const outs=Dictionary.empty(Dictionary.Keys.Uint(15),MessageValue);
 if(outMessage)outs.set(0,outMessage);
 return beginCell().store(storeTransaction({
  address:BigInt("0x"+address.slice(2)),lt:BigInt(lt),prevTransactionHash:0n,prevTransactionLt:0n,
  now:1796100000,outMessagesCount:outs.size,oldStatus:"active",endStatus:"active",
  inMessage,outMessages:outs,totalFees:{coins:0n},
  stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32)},
  description:address===vault?{...phase,actionPhase:{...action,actionListHash:commit}}:phase,
 })).endCell();
}
const fullMessageCell=beginCell().store(storeMessage(finalMsg)).endCell();
const dispatch=tx(vault,123,undefined,finalMsg),receipt=tx(buyer,124,finalMsg);
const expected={dispatchTransactionCell:dispatch,receiptTransactionCell:receipt,
 actionListBoc:list.toBoc(),storedTemplateHash:wrapped.hash().toString("hex"),
 source:vault,buyer,amountNano,receiptBodyHash:body.hash().toString("hex"),
 actualMessageHash:fullMessageCell.hash().toString("hex")};

test("authentic c5 and one exact outbound/inbound refund bind despite changed wire hash",()=>{
 assert.notEqual(expected.storedTemplateHash,expected.actualMessageHash);
 const r=verifyRefundActionToChainBinding(expected);
 assert.equal(r.templateToExactMessageBindingVerified,true);
 assert.equal(r.actionListPreimageVerified,true);
 assert.equal(r.actionListHashCommittedInTransaction,true);
 assert.equal(r.dispatchTransactionHash,dispatch.hash().toString("hex"));
 assert.equal(r.authenticatedHistoricalFinality,false);
 assert.equal(r.independentSignerApproved,false);
 assert.equal(r.maySign,false);
 assert.equal(r.mayBroadcast,false);
});
test("rejects altered action c5, template, wire message, recipient, amount and body",()=>{
 const cases=[
  {actionListBoc:beginCell().endCell().toBoc()},
  {storedTemplateHash:"aa".repeat(32)},
  {actualMessageHash:"aa".repeat(32)},
  {buyer:"0:"+"33".repeat(32)},
  {amountNano:"200000001"},
  {receiptBodyHash:"aa".repeat(32)},
  {source:"0:"+"44".repeat(32)},
  {dispatchTransactionCell:tx(vault,123,undefined,finalMsg,123n)}
 ];
 for(const delta of cases)
  assert.throws(()=>verifyRefundActionToChainBinding({...expected,...delta}));
});
test("rejects recipient transaction without the exact inbound message",()=>{
 assert.throws(()=>verifyRefundActionToChainBinding({...expected,
  receiptTransactionCell:tx(buyer,124,undefined)}));
});
