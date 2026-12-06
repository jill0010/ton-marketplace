import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,storeMessageRelaxed,Cell} from "@ton/core";
import {acquireMainnetBuyerPaymentProof,inspectS09PaymentTransactionLocators,recoverCommittedMainnetRefundAction}
 from "./v3-mainnet-payment-proof-acquire.mjs";
const A="0:"+"11".repeat(32),B="0:"+"22".repeat(32);
const HEX="ab".repeat(32),MSG="cd".repeat(32),BH="ef".repeat(32);
const order={marketplace:A,buyer:B,paymentTxHash:HEX,inboundMessageHash:MSG};
const shard="8000000000000000",mc=46894135;
const recipient={
 account:A,hash:HEX,lt:"1234567",mc_block_seqno:mc,
 block_ref:{workchain:0,shard,seqno:1234},
 in_msg:{hash:MSG,source:B}
};
const source={
 account:B,hash:BH,lt:"1234555",mc_block_seqno:mc,
 block_ref:{workchain:0,shard,seqno:1233},
 out_msgs:[{hash:MSG,destination:A}]
};
const hash=Buffer.alloc(32,17).toString("base64");
function mock(){
 const calls=[],history=[];
 const fetcher=async(raw,options)=>{
  const url=new URL(raw);calls.push(url);
  assert.equal(options.method,"GET");
  assert.equal(url.hostname,"toncenter.com");
  let result;
  if(url.pathname==="/api/v3/transactions")result={transactions:[recipient]};
  else if(url.pathname==="/api/v3/transactionsByMessage")result={transactions:[source]};
  else if(url.pathname==="/api/v2/lookupBlock"){
   const wc=Number(url.searchParams.get("workchain"));
   const seq=Number(url.searchParams.get("seqno"));
   result={ok:true,result:{workchain:wc,seqno:seq,
    shard,root_hash:hash,file_hash:hash}};
  }else throw Error("Unexpected external endpoint");
  return {ok:true,json:async()=>result};
 };
 const historicalFetcher=async(args)=>{
  history.push(args);
  return {networkGlobalId:-239,account:args.account,
   transactionLt:args.transactionLt,masterchainBlock:args.masterchainBlock,
   shardBlock:args.shardBlock,
   masterchainBoc:Buffer.from("fake historical masterchain").toString("base64"),
   shardBoc:Buffer.from("fake historical shard").toString("base64")};
 };
 return {calls,history,fetcher,historicalFetcher,toncenterApiKey:"0123456789abcdef0123456789abcdef"};
}
test("S09 indexed payment locates BOTH original buyer wallet and Marketplace transactions",()=>{
 const located=inspectS09PaymentTransactionLocators({order,
  recipientTransactions:[recipient],sourceTransactions:[source]});
 assert.equal(located.marketplace.transactionHash,HEX);
 assert.equal(located.buyer.transactionHash,BH);
 assert.equal(located.buyer.transactionLt,"1234555");
 assert.equal(located.marketplace.transactionLt,"1234567");
 assert.equal(located.buyer.mcSeqno,mc);
});
test("S09 automatically collects both MC/shard BOCs but never claims finality",async()=>{
 const m=mock();
 const result=await acquireMainnetBuyerPaymentProof({order,...m});
 assert.equal(result.verified,false);
 assert.equal(result.maySign,false);
 assert.equal(result.mayBroadcast,false);
 assert.equal(result.buyerProof.transactionHash,BH);
 assert.equal(result.marketplaceProof.transactionHash,HEX);
 assert.equal(m.history.length,2);
 assert.equal(m.calls.filter(x=>x.pathname==="/api/v2/lookupBlock").length,3);
 assert.match(result.buyerProof.masterchainBlock,/^\(-1,8000000000000000,46894135\):/);
 assert.match(result.marketplaceProof.shardBlock,/^\(0,8000000000000000,1234\):/);
});
test("S09 locator ambiguity and buyer/source spoofing fail before historical proof fetch",async()=>{
 for(const patch of [
  {recipientTransactions:[recipient,recipient],sourceTransactions:[source]},
  {recipientTransactions:[recipient],sourceTransactions:[source,source]},
  {recipientTransactions:[{...recipient,in_msg:{...recipient.in_msg,source:A}}],
   sourceTransactions:[source]},
  {recipientTransactions:[recipient],sourceTransactions:[{...source,account:A}]},
  {recipientTransactions:[{...recipient,hash:BH}],sourceTransactions:[source]},
  {recipientTransactions:[recipient],sourceTransactions:[{...source,block_ref:{...source.block_ref,workchain:-1}}]}
 ]){
  assert.throws(()=>inspectS09PaymentTransactionLocators({order,...patch}));
 }
 const m=mock();
 await assert.rejects(acquireMainnetBuyerPaymentProof({
  order:{...order,inboundMessageHash:BH},...m
 }),/mismatch|missing|ambiguous/i);
 assert.equal(m.history.length,0);
});
test("S09 incomplete indexer out_msgs is only a locator hint, never proof",()=>{
 const loc=inspectS09PaymentTransactionLocators({
  order,recipientTransactions:[recipient],
  sourceTransactions:[{...source,out_msgs:[]}]
 });
 assert.equal(loc.buyer.transactionHash,BH);
 assert.equal(loc.marketplace.transactionHash,HEX);
 // Native verified message Cells, not indexer fields, decide finality.
});
test("S09 wrong resolved historical identity is never accepted as proof",async()=>{
 const m=mock();
 await assert.rejects(acquireMainnetBuyerPaymentProof({
  order,fetcher:m.fetcher,historicalFetcher:async(args)=>({
   networkGlobalId:-3,account:args.account,transactionLt:args.transactionLt,
   masterchainBlock:args.masterchainBlock,shardBlock:args.shardBlock
  })
 }),/identity mismatch/);
});


test("S09 refund acquisition preserves exact historical Vault Account proof",async()=>{
 const m=mock();
 const result=await acquireMainnetBuyerPaymentProof({order,...m,sourceWithAccount:true,
  historicalFetcher:async args=>{
   const snapshot=await m.historicalFetcher(args);
   return {...snapshot,...(args.withAccount?{accountProofBoc:"account-proof",accountBoc:"account-state"}:{})};
  }});
 assert.equal(m.history.filter(x=>x.withAccount).length,1);
 assert.equal(m.history.find(x=>x.withAccount).account,B);
 assert.equal(result.buyerProof.accountBoc,"account-state");
 assert.equal(result.marketplaceProof.accountBoc,undefined);
 assert.equal(result.maySign,false);
});


test("S09 reconstructs Tolk RichBounce refund action using TVM v12 extra_flags, never accepting a mismatched commitment",()=>{
 const body=beginCell().storeUint(0x72730506,32).storeUint(1,64)
  .storeUint(1,64).storeUint(1,64).storeCoins(200000000n).endCell();
 const message={info:{type:"internal",ihrDisabled:true,bounce:true,bounced:false,
  src:Address.parse(A),dest:Address.parse(B),value:{coins:200000000n},
  ihrFee:3n,forwardFee:1234n,createdLt:99n,createdAt:1796100000},body};
 const template=beginCell().store(storeMessageRelaxed({
  info:{...message.info,src:null,forwardFee:0n,createdLt:0n,createdAt:0},body
 })).endCell();
 const storedTemplateHash=beginCell().storeRef(template).endCell().hash().toString("hex");
 const action=beginCell().storeRef(beginCell().endCell()).storeUint(0x0ec3c86d,32)
  .storeUint(1,8).storeRef(template).endCell();
 const actionListHash=action.hash().toString("hex");
 const args={message,vault:A,storedTemplateHash,actionListHash};
 const recovered=recoverCommittedMainnetRefundAction(args);
 assert.equal(Cell.fromBoc(recovered)[0].hash().toString("hex"),actionListHash);
 assert.throws(()=>recoverCommittedMainnetRefundAction({...args,actionListHash:"ff".repeat(32)}),/preimage unavailable/);
 assert.throws(()=>recoverCommittedMainnetRefundAction({...args,storedTemplateHash:"ff".repeat(32)}),/preimage unavailable/);
});
