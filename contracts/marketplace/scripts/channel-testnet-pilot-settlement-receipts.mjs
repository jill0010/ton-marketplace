// Read-only reconciliation for the exact real-channel Testnet pilot.
// No wallet, signer, DB or broadcast. Indexer locators are never finality.
import {Address,Cell,loadMessage,loadTransaction} from "@ton/core";
import {ID,VAULT,FUND_TX,inspectSignedPilot,readSettlement,readSettlementLock} from "./channel-testnet-pilot-settlement-submit.mjs";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {fetchHistoricalTestnetBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {verifyTestnetShardAccount,parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
const IDNUM=BigInt("0x"+ID.replaceAll("-",""));
const BUYER=Address.parse("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0").toRawString();
const SELLER=Address.parse("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu").toRawString();
const assert=(x,m)=>{if(!x)throw Error(m)};
const raw=x=>Address.parse(x).toRawString(),hash=c=>c.hash().toString("hex");
function hex(s){
 assert(typeof s==="string","Missing locator hash");
 if(/^[0-9a-f]{64}$/i.test(s))return s.toLowerCase();
 const b=Buffer.from(s,"base64");assert(b.length===32&&b.toString("base64")===s,"Invalid locator hash");return b.toString("hex");
}
function account(tx,address){assert(tx.address===BigInt("0x"+address.slice(2)),"Wrong transaction account")}
function executed(tx,requireActions=false){
 const d=tx.description;
 assert(d?.type==="generic"&&d.aborted===false&&d.destroyed===false&&d.computePhase?.type==="vm"&&d.computePhase.success===true,"Transaction execution not successful");
 if(requireActions||d.actionPhase)assert(d.actionPhase?.success===true&&d.actionPhase.resultCode===0,"Transaction actions failed");
 assert(!d.bouncePhase,"Unexpected bounce phase");
}
function internal(cell,src,dest,value){
 const m=loadMessage(cell.beginParse());
 assert(m.info.type==="internal"&&m.info.bounced===false&&raw(m.info.src.toRawString())===src&&raw(m.info.dest.toRawString())===dest&&m.info.value.coins===value,"Message sender, recipient or amount mismatch");
 return m;
}
export function inspectPayoutMessage(cell,kind,P){
 const dest=kind===1?SELLER:kind===3?BUYER:null;
 assert(dest,"Unexpected payout kind");
 const amount=kind===1?10000000n:200000000n;
 const m=internal(cell,P.vault,dest,amount),b=m.body.beginParse();
 assert(b.loadUint(32)===0x43480103&&b.loadUintBig(128)===IDNUM&&b.loadBuffer(32).toString("hex")===P.statementHash&&b.loadUint(8)===kind,"Wrong payout order or decision");
 b.endParse();return {kind,destination:dest,amountNano:amount.toString(),messageHash:hash(cell)};
}
function inspectDispatch(txCell,signedBody,P){
 const tx=loadTransaction(txCell.beginParse());account(tx,P.vault);executed(tx,true);
 assert(tx.now>=P.expiresAt-900&&tx.now<=P.expiresAt,"Dispatch outside decision window");
 assert(tx.prevTransactionHash===BigInt("0x"+FUND_TX),"Dispatch not directly linked to authenticated funding");
 const m=messages(txCell);assert(m.inbound&&m.outbound.length===2,"Expected exactly two payout actions");
 const incoming=internal(m.inbound,SELLER,P.vault,120000000n);
 assert(hash(incoming.body)===hash(signedBody),"Wrong settlement message body");
 const seen=new Set(),payouts=[];
 for(const cell of m.outbound){
  const decoded=loadMessage(cell.beginParse()),b=decoded.body.beginParse();
  assert(b.loadUint(32)===0x43480103,"Unexpected outbound action");
  b.skip(128+256);const kind=b.loadUint(8);
  assert(!seen.has(kind),"Duplicate payout kind");seen.add(kind);payouts.push(inspectPayoutMessage(cell,kind,P));
 }
 assert(seen.has(1)&&seen.has(3),"Missing seller or buyer payout");
 return {tx,payouts};
}
function inspectReceipt(cell,payout,dispatchTime,P){
 const tx=loadTransaction(cell.beginParse());account(tx,payout.destination);executed(tx);
 assert(tx.now>=dispatchTime,"Receipt predates dispatch");
 const m=messages(cell);assert(m.inbound&&hash(m.inbound)===payout.messageHash,"Exact payout message not received");
 const received=inspectPayoutMessage(m.inbound,payout.kind,P);
 assert(received.amountNano===payout.amountNano&&tx.description.creditPhase?.credit?.coins===BigInt(payout.amountNano),"Full payout credit not confirmed");
 return {...payout,transactionHash:hash(cell),creditedNano:payout.amountNano,creditedAt:tx.now,receiptFeesNano:tx.totalFees.coins.toString()};
}
async function run(binary,config,settlementPath){
 assert(isAbsolute(binary)&&isAbsolute(config)&&isAbsolute(settlementPath),"Absolute pinned proof paths required");
 const signed=readSettlement(settlementPath),checked=inspectSignedPilot(signed,Math.floor(Date.now()/1000),true),lock=readSettlementLock();
 assert(lock.orderId===ID&&lock.vault===VAULT&&lock.networkGlobalId===-3&&lock.statementHash===checked.statementHash&&lock.expiresAt===checked.expiresAt&&lock.bodyHash===hash(checked.body)&&lock.submittedOrUnknown===true,"Missing matching durable submission lock");
 const P={vault:VAULT,orderId:ID,statementHash:checked.statementHash,expiresAt:checked.expiresAt};
 const roots=[checked.body];
 const {get}=createFixtureLocatorReader(),reader=createFixtureRawReader();
 async function lookup(workchain,shard,seqno){
  assert(Number.isSafeInteger(seqno)&&seqno>0,"Invalid block height");
  const signedShard=BigInt.asIntN(64,BigInt("0x"+shard)).toString();
  const j=await get("/api/v2/lookupBlock",{workchain,shard:signedShard,seqno});
  assert(j.ok===true&&j.result?.workchain===workchain&&j.result.seqno===seqno,"Block lookup mismatch");
  return parseLiteBlockId("("+workchain+","+shard+","+seqno+"):"+hex(j.result.root_hash)+":"+hex(j.result.file_hash),workchain);
 }
 async function authenticate(t,address){
  assert(raw(t.account)===address&&t.block_ref?.workchain===0&&/^[0-9a-f]{16}$/i.test(t.block_ref.shard)&&typeof t.lt==="string"&&/^[1-9][0-9]{0,19}$/.test(t.lt),"Invalid indexed transaction locator");
  const mc=await lookup(-1,"8000000000000000",t.mc_block_seqno),shard=await lookup(0,t.block_ref.shard,t.block_ref.seqno);
  const p=/^\(-1,8000000000000000,(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(mc);
  assert(p,"Invalid masterchain identity");
  const a=verifyTestnetShardAccount({binary,config,account:address,shardBlock:shard,masterchainSeqno:Number(p[1]),masterchainRootHash:p[2].toLowerCase(),masterchainFileHash:p[3].toLowerCase()});
  assert(a.networkGlobalId===-3&&a.masterchainProofVerified===true&&a.shardDescriptorChecked===true&&a.masterchainBlock===mc&&a.shardBlock===shard,"Unauthenticated shard");
  const bytes=await fetchHistoricalTestnetBlock({blockId:shard,fetcher:reader.fetcher});
  const exact=getExactTransactionCellFromBlock(bytes,{account:address,lt:t.lt,hash:hex(t.hash),shardBlock:shard,networkGlobalId:-3});
  return {...exact,masterchainBlock:mc,shardBlock:shard};
 }
 const list=await get("/api/v3/transactions",{account:P.vault,start_utime:P.expiresAt-900,end_utime:P.expiresAt,limit:20});
 const candidates=list.transactions?.filter(t=>raw(t.account)===P.vault&&t.in_msg?.source&&raw(t.in_msg.source)===SELLER&&String(t.in_msg.value)==="120000000");
 assert(candidates?.length===1,"Settlement transaction absent or ambiguous; never resend");
 const dispatch=await authenticate(candidates[0],P.vault);
 const verified=inspectDispatch(dispatch.transactionCell,roots[0],P);
 const receipts=[];
 for(const payout of verified.payouts){
  const r=await get("/api/v3/transactionsByMessage",{msg_hash:payout.messageHash,direction:"in",limit:10});
  const matches=r.transactions?.filter(t=>raw(t.account)===payout.destination);
  assert(matches?.length===1,"Recipient receipt absent or ambiguous; read-only reconciliation required");
  const a=await authenticate(matches[0],payout.destination);
  receipts.push({...inspectReceipt(a.transactionCell,payout,verified.tx.now,P),masterchainBlock:a.masterchainBlock,shardBlock:a.shardBlock});
 }
 const result={networkGlobalId:-3,vault:P.vault,orderId:P.orderId,statementHash:P.statementHash,dispatchTransactionHash:hash(dispatch.transactionCell),dispatchMasterchainBlock:dispatch.masterchainBlock,dispatchShardBlock:dispatch.shardBlock,dispatchAuthenticated:true,receipts:receipts.sort((a,b)=>a.kind-b.kind),recipientReceiptsVerified:true,syntheticFixtureOnly:false,mayBroadcast:false,mayMarkPaid:false};
 return {...result,evidenceHash:createHash("sha256").update(JSON.stringify(result)).digest("hex")};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 assert(process.argv.length===5,"Usage: node script /absolute/lite-client /absolute/testnet-config /absolute/settlement.json");
 const emit=console.log.bind(console);console.log=(...x)=>console.error(...x);
 emit(JSON.stringify(await run(...process.argv.slice(2)),null,2));
}
