import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,loadMessage,storeMessage,storeTransaction} from "@ton/core";
import {assertExactRefundMessageCells,auditRefundTemplateAndChainMessage} from "./v3-testnet-refund-message-binding.mjs";
const source="0:"+"11".repeat(32),recipient="0:"+"22".repeat(32);
const body=beginCell().storeUint(0x12345678,32).endCell();
const message={
 info:{type:"internal",ihrDisabled:true,bounce:false,bounced:false,
  src:Address.parse(source),dest:Address.parse(recipient),value:{coins:200000000n},
  ihrFee:0n,forwardFee:0n,createdLt:14n,createdAt:1796100000},
 body
};
const messageCell=beginCell().store(storeMessage(message)).endCell();
const MessageValue={serialize:(msg,b)=>b.storeRef(beginCell().store(storeMessage(msg))),parse:s=>loadMessage(s.loadRef().beginParse())};
const storage={storageFeesCollected:0n,storageFeesDue:null,statusChange:"unchanged"};
const action={success:true,valid:true,noFunds:false,statusChange:"unchanged",
 resultCode:0,totalActions:1,specActions:0,skippedActions:0,messagesCreated:1,
 actionListHash:123456789n,totalMessageSize:{cells:1n,bits:80n}};
function tx(addr,lt,inMessage,outMessages,description){
 return beginCell().store(storeTransaction({
  address:BigInt("0x"+addr.slice(2)),lt:BigInt(lt),prevTransactionHash:0n,
  prevTransactionLt:0n,now:1796100000,
  outMessagesCount:outMessages.size,oldStatus:"active",endStatus:"active",
  inMessage,outMessages,totalFees:{coins:0n},
  stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32)},description
 })).endCell();
}
function fixture(){
 const sent=Dictionary.empty(Dictionary.Keys.Uint(15),MessageValue);sent.set(0,message);
 const d=tx(source,"123",undefined,sent,{
  type:"generic",creditFirst:false,storagePhase:storage,computePhase:{type:"skipped",reason:"no-state"},
  actionPhase:action,aborted:false,destroyed:false
 });
 const r=tx(recipient,"124",message,Dictionary.empty(Dictionary.Keys.Uint(15),MessageValue),{
  type:"generic",creditFirst:false,storagePhase:storage,computePhase:{type:"skipped",reason:"no-state"},
  aborted:false,destroyed:false
 });
 return {d,r,expected:{source,recipient,amountNano:"200000000",
  messageHash:messageCell.hash().toString("hex"),receiptBodyHash:body.hash().toString("hex")}};
}
test("exact full outbound and inbound Cell, amount and BODY digest bind without granting signing",()=>{
 const {d,r,expected}=fixture();
 const result=assertExactRefundMessageCells(d,r,expected);
 assert.equal(result.exactMessageAndAmountVerified,true);
 assert.equal(result.recipientMessageBodyHash,expected.receiptBodyHash);
 assert.equal(result.dispatchActionListHash,123456789n.toString(16).padStart(64,"0"));
 assert.equal(result.actionListHashCommittedInTransaction,true);
 assert.equal(result.actionListPreimageVerified,false);
 assert.equal(result.independentSignerApproved,false);
 assert.equal(result.maySign,false);
});
test("rejects missing or untrusted dispatch action-list commitment",()=>{
 const {d,r,expected}=fixture();
 // A successful action phase without a committed action-list identity
 // cannot be used as evidence of a concrete action execution trace.
 const absent=tx(source,"123",undefined,(()=>{
   const sent=Dictionary.empty(Dictionary.Keys.Uint(15),MessageValue);
   sent.set(0,message);return sent;
 })(),{
   type:"generic",creditFirst:false,storagePhase:storage,
   computePhase:{type:"skipped",reason:"no-state"},
   actionPhase:{...action,actionListHash:0n},aborted:false,destroyed:false
 });
 assert.throws(()=>assertExactRefundMessageCells(absent,r,expected),/action-list commitment/);
});
test("incorrect refund amount, recipient, message and body are rejected",()=>{
 const {d,r,expected}=fixture();
 for(const delta of [
  {amountNano:"200000001"},{recipient:"0:"+"33".repeat(32)},
  {messageHash:"aa".repeat(32)},{receiptBodyHash:"bb".repeat(32)}
 ])assert.throws(()=>assertExactRefundMessageCells(d,r,{...expected,...delta}));
});

test("template reconstruction and exact chain message remain fail-closed without action-list evidence",()=>{
 const {d,r,expected}=fixture();
 const proof=assertExactRefundMessageCells(d,r,expected);
 const audited=auditRefundTemplateAndChainMessage({
   storedTemplateHash:messageCell.hash().toString("hex"),
   reconstructedTemplateCell:messageCell,
   actualMessageHash:expected.messageHash,
   verifiedMessageBinding:proof,
 });
 assert.equal(audited.templateReconstructionMatched,true);
 assert.equal(audited.exactOutboundInboundMessageMatched,true);
 assert.equal(audited.cryptographicTemplateToChainBindingProven,false);
 assert.equal(audited.signingBlocked,true);
 assert.equal(audited.maySign,false);
 assert.equal(audited.mayBroadcast,false);
});
test("template hash and actual message must separately match their Cells",()=>{
 const {d,r,expected}=fixture();
 const proof=assertExactRefundMessageCells(d,r,expected);
 const valid={storedTemplateHash:messageCell.hash().toString("hex"),reconstructedTemplateCell:messageCell,actualMessageHash:expected.messageHash,verifiedMessageBinding:proof};
 assert.throws(()=>auditRefundTemplateAndChainMessage({...valid,storedTemplateHash:"aa".repeat(32)}));
 assert.throws(()=>auditRefundTemplateAndChainMessage({...valid,actualMessageHash:"bb".repeat(32)}));
 assert.throws(()=>auditRefundTemplateAndChainMessage({...valid,verifiedMessageBinding:{...proof,exactMessageAndAmountVerified:false}}));
 const flags=auditRefundTemplateAndChainMessage({...valid,authenticatedActionList:true,masterchainFinalityVerified:true});
 assert.equal(flags.cryptographicTemplateToChainBindingProven,false);
 assert.equal(flags.maySign,false);
});
