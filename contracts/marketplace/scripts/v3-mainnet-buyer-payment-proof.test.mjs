import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,loadMessage,storeMessage,storeTransaction} from "@ton/core";
import {inspectMainnetBuyerPaymentTraceCells,verifyMainnetBuyerPaymentProof}
 from "./v3-mainnet-buyer-payment-proof.mjs";

const buyer="0:"+"11".repeat(32),marketplace="0:"+"22".repeat(32);
const hash=c=>c.hash().toString("hex");
const data={buyer,marketplace,productId:"1",queryId:"19",priceNano:"10000000"};
const body=beginCell().storeUint(0x71b00100,32).storeUint(1n,64)
 .storeCoins(10000000n).storeUint(19n,64).storeUint(1796190000,32).endCell();
const message={
 info:{type:"internal",ihrDisabled:true,bounce:true,bounced:false,
  src:Address.parse(buyer),dest:Address.parse(marketplace),
  value:{coins:210000000n},ihrFee:0n,forwardFee:0n,
  createdLt:14n,createdAt:1796100000},body
};
const MessageValue={serialize:(m,s)=>s.storeRef(beginCell().store(storeMessage(m)).endCell()),
 parse:s=>loadMessage(s.loadRef().beginParse())};
const storage={storageFeesCollected:0n,storageFeesDue:null,statusChange:"unchanged"};
const vm={type:"vm",success:true,messageStateUsed:false,accountActivated:false,
 gasFees:0n,gasUsed:1n,gasLimit:1000n,gasCredit:null,mode:0,exitCode:0,
 exitArg:null,vmSteps:1,vmInitStateHash:0n,vmFinalStateHash:0n};
const action={success:true,valid:true,noFunds:false,statusChange:"unchanged",
 resultCode:0,resultArg:null,totalActions:1,specActions:0,skippedActions:0,
 messagesCreated:1,actionListHash:123456789n,
 totalMessageSize:{cells:1n,bits:80n}};
function makeTx(address,inMessage,outMessages,descOverrides={}){
 return beginCell().store(storeTransaction({
  address:BigInt("0x"+address.slice(2)),lt:123n,
  prevTransactionHash:0n,prevTransactionLt:0n,now:1796100000,
  outMessagesCount:outMessages.size,oldStatus:"active",endStatus:"active",
  inMessage,outMessages,totalFees:{coins:0n},
  stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32)},
  description:{type:"generic",creditFirst:false,storagePhase:storage,
   computePhase:vm,actionPhase:action,aborted:false,destroyed:false,
   ...descOverrides}
 })).endCell();
}
const empty=()=>Dictionary.empty(Dictionary.Keys.Uint(15),MessageValue);
function fixture(changes={}){
 const outbound=empty();outbound.set(0,changes.message??message);
 const buy=makeTx(buyer,undefined,outbound,changes.senderDescription);
 const receipt=makeTx(marketplace,changes.message??message,empty(),
  changes.receiverDescription);
 const messageCell=beginCell().store(storeMessage(changes.message??message)).endCell();
 return {buy,receipt,messageHash:hash(messageCell)};
}
test("S09 wallet and Marketplace exact transaction cells bind the full BuyProductV2 transfer",()=>{
 const f=fixture();
 const report=inspectMainnetBuyerPaymentTraceCells({
  ...data,buyerTransactionCell:f.buy,marketplaceTransactionCell:f.receipt,
  messageHash:f.messageHash
 });
 assert.equal(report.exactWalletToMarketplaceMessageVerified,true);
 assert.equal(report.priceNano,"10000000");
 assert.equal(report.reserveNano,"200000000");
 assert.equal(report.masterchainProofVerified,false);
 assert.equal(report.recipientFinalized,false);
 assert.equal(report.orderCompleted,false);
 assert.equal(report.maySign,false);
 assert.equal(report.mayBroadcast,false);
});
test("S09 purchase proof rejects wrong message/product/query/amount/identity",()=>{
 const f=fixture();
 const good={...data,buyerTransactionCell:f.buy,marketplaceTransactionCell:f.receipt,
  messageHash:f.messageHash};
 for(const patch of [
  {productId:"2"},{queryId:"20"},{priceNano:"10000001"},
  {buyer:marketplace},{buyer:"0:"+"33".repeat(32)},
  {marketplace:"0:"+"33".repeat(32)},{messageHash:"ff".repeat(32)},
  {buyerTransactionCell:f.receipt},{marketplaceTransactionCell:f.buy}
 ])assert.throws(()=>inspectMainnetBuyerPaymentTraceCells({...good,...patch}));
 const changed=fixture({message:{...message,info:{...message.info,value:{coins:210000001n}}}});
 assert.throws(()=>inspectMainnetBuyerPaymentTraceCells({
  ...data,buyerTransactionCell:changed.buy,marketplaceTransactionCell:changed.receipt,
  messageHash:changed.messageHash
 }),/amount mismatch/);
});
test("S09 aborted wallet/Marketplace transaction cannot be payment finality",()=>{
 for(const [senderDescription,receiverDescription] of [
  [{aborted:true},undefined],[undefined,{aborted:true}],
  [{computePhase:{...vm,success:false}},undefined],
  [undefined,{actionPhase:{...action,success:false}}]
 ]){
  const f=fixture({senderDescription,receiverDescription});
  assert.throws(()=>inspectMainnetBuyerPaymentTraceCells({
   ...data,buyerTransactionCell:f.buy,marketplaceTransactionCell:f.receipt,
   messageHash:f.messageHash
  }),/did not execute/);
 }
});
test("S09 Mainnet proof wrapper never accepts unverified operator booleans",()=>{
 const f=fixture(),proof={
  account:buyer,transactionHash:hash(f.buy),transactionLt:"123",
  masterchainProofVerified:true,exactTransactionIncluded:true
 };
 assert.throws(()=>verifyMainnetBuyerPaymentProof({
  ...data,buyerTransactionHash:hash(f.buy),
  marketplaceTransactionHash:hash(f.receipt),messageHash:f.messageHash,
  buyerProof:{...proof},marketplaceProof:{...proof,account:marketplace,
   transactionHash:hash(f.receipt)}
 }),/Exact pinned Mainnet transaction BOC identity required/);
});
