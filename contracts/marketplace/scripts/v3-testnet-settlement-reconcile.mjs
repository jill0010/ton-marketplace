// S08 F03: read-only reconciliation of a previously attempted TESTNET settlement.
// Never removes locks, signs a statement or submits a transaction.
// In particular, Acton failure is not evidence that a wallet did not broadcast.
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {Address,Cell} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";

const ROOT="/var/lib/ton-v3-testnet-settlement";
const CONFIG="/etc/ton-v3-testnet-settlement";
const HEX=/^[0-9a-f]{64}$/;
const ID=/^[1-9][0-9]{0,18}$/;
const URL_BASE="https://testnet.toncenter.com/api/v2/";

export function rawAddress(input){
 if(typeof input!=="string")throw Error("Missing chain address");
 return Address.parse(input).toRawString().toLowerCase();
}
export function classifySenderTransactions(txs,vault,cutoff){
 if(!Array.isArray(txs)||!ID.test(String(cutoff))||!/^0:[0-9a-f]{64}$/.test(vault))
  throw Error("Invalid reconciliation input");
 const matches=[],otherTransfers=[];
 for(const tx of txs){
  if(!Number.isSafeInteger(tx.utime)||!tx.transaction_id?.lt)
   throw Error("Incomplete TESTNET sender transaction");
  if(tx.utime<Number(cutoff))continue;
  for(const out of tx.out_msgs??[]){
   if(!out.destination)continue;
   const dest=rawAddress(out.destination);
   const item={utime:tx.utime,lt:String(tx.transaction_id.lt),destination:dest,value:String(out.value??"")};
   if(dest===vault)matches.push(item);
   else otherTransfers.push(item);
  }
 }
 return {matchingVaultTransfers:matches,otherTransfers};
}
async function toncenter(path,options,fetcher){
 const response=await fetcher(URL_BASE+path,{...options,redirect:"error",signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error("TESTNET RPC HTTP "+response.status);
 const body=await response.json();
 if(body?.ok!==true)throw Error("TESTNET RPC rejected "+path.split("?")[0]);
 return body.result;
}
async function walletHistory(address,cutoff,fetcher){
 const collected=[],seen=new Set();
 let cursor=null,olderReached=false,previousLt=null;
 for(let page=0;page<20&&!olderReached;page++){
  const p=new URLSearchParams({address,limit:"100",archival:"true"});
  if(cursor){p.set("lt",cursor.lt);p.set("hash",cursor.hash);}
  const rows=await toncenter("getTransactions?"+p.toString(),{},fetcher);
  if(!Array.isArray(rows))throw Error("Unexpected wallet history payload");
  if(rows.length===0){olderReached=true;break;}
  let advanced=0;
  for(const tx of rows){
   const lt=BigInt(String(tx.transaction_id?.lt??"0"));
   if(lt<=0n)throw Error("Invalid sender transaction LT");
   const key=String(tx.transaction_id.lt)+":"+String(tx.transaction_id.hash);
   if(seen.has(key))continue;
   if(previousLt!==null&&lt>=previousLt)throw Error("Out-of-order wallet transactions");
   previousLt=lt;seen.add(key);advanced++;
   if(!Number.isSafeInteger(tx.utime))throw Error("Missing sender transaction time");
   if(tx.utime<cutoff){olderReached=true;break;}
   collected.push(tx);
  }
  if(olderReached||rows.length<100){olderReached=true;break;}
  const tail=rows[rows.length-1].transaction_id;
  if(!tail?.lt||!tail.hash||advanced===0)throw Error("Wallet history pagination stalled");
  cursor={lt:String(tail.lt),hash:String(tail.hash)};
 }
 if(!olderReached)throw Error("Wallet transaction history too busy to reconcile safely");
 return collected;
}
async function getter(vault,name,fetcher){
 const result=await toncenter("runGetMethod",{
  method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({address:vault,method:name,stack:[]})
 },fetcher);
 if(result?.exit_code!==0||!Array.isArray(result.stack)||result.stack.length!==1||
    result.stack[0]?.[0]!=="num")throw Error("Vault getter failed: "+name);
 return BigInt(result.stack[0][1]);
}
export async function reconcileTestnetSettlementOrder({
 orderId,root=ROOT,configDir=CONFIG,fetcher=fetch,now=Date.now()
}={}){
 const id=String(orderId??"");
 if(!ID.test(id))throw Error("Pinned order ID required");
 const lock=JSON.parse(readFileSync(root+"/order-"+id+".submitting","utf8"));
 if(lock.networkGlobalId!==-3||String(lock.orderId)!==id||
    !HEX.test(lock.statementHash??"")||!Number.isSafeInteger(lock.createdAt)||
    lock.createdAt>now||now-lock.createdAt<3600000)
  throw Error("TESTNET lock must be exact, mature and unchanged");
 const record=JSON.parse(readFileSync(root+"/"+lock.statementHash+".json","utf8"));
 const bodyRoots=Cell.fromBoc(Buffer.from(record.bodyBoc,"base64"));
 if(bodyRoots.length!==1)throw Error("Ambiguous settlement body");
 const b=bodyRoots[0].beginParse();
 if(b.loadUint(32)!==0x72730503)throw Error("Wrong settlement operation");
 const statementBoc=b.loadRef().toBoc().toString("base64");
 b.loadRef();b.endParse();
 const statement=inspectTestnetStatementBoc(statementBoc,Math.floor(lock.createdAt/1000));
 const cfg=JSON.parse(readFileSync(configDir+"/worker.json","utf8"));
 if(statement.statementHash!==lock.statementHash||record.statementHash!==lock.statementHash||
    String(statement.orderId)!==id||statement.networkGlobalId!==-3||
    statement.vault!==record.vault||statement.marketplace!==cfg.marketplace||
    cfg.networkGlobalId!==-3||cfg.mode!=="testnet-submit")
  throw Error("Lock/statement/operator configuration mismatch");
 const vault=rawAddress(statement.vault),sender=rawAddress(cfg.authorizedSender);
 const cutoff=Math.floor(lock.createdAt/1000)-120;
 const history=await walletHistory(sender,cutoff,fetcher);
 const transfers=classifySenderTransactions(history,vault,cutoff);
 const [status,inFlight,paid,info]=await Promise.all([
  getter(vault,"reserveVaultStatusV3",fetcher),
  getter(vault,"reserveVaultInFlightV3",fetcher),
  getter(vault,"reserveVaultPaidV3",fetcher),
  toncenter("getAddressInformation?"+new URLSearchParams({address:vault}),{},fetcher)
 ]);
 const historicalLt=String(JSON.parse(readFileSync(configDir+"/orders/"+id+".json","utf8")).vaultProof?.proof?.transactionLt??"");
 const latestLt=String(info?.last_transaction_id?.lt??"");
 const unchanged=historicalLt.length>0&&historicalLt===latestLt;
 const hasAttempt=transfers.matchingVaultTransfers.length>0;
 return Object.freeze({
  orderId:id,networkGlobalId:-3,statementHash:lock.statementHash,
  lockedVault:vault,authorizedSender:sender,lockCreatedAt:lock.createdAt,
  walletHistoryTraversedToBeforeLock:true,walletTransactionsSinceLock:history.length,
  matchingVaultTransfers:transfers.matchingVaultTransfers,
  otherDestinationsSinceLock:[...new Set(transfers.otherTransfers.map(t=>t.destination))],
  vaultStatus:String(status),vaultInFlight:String(inFlight),vaultPaid:String(paid),
  pinnedLastTransactionLt:historicalLt,chainLastTransactionLt:latestLt,
  lastTransactionMatchesPinnedHistory:unchanged,
  previousSubmissionDetected:hasAttempt,
  // This is a recovery diagnostic only. No code here alters the lock.
  candidateForManualLockRecovery:!hasAttempt&&status===2n&&inFlight===200000000n&&paid===0n&&unchanged,
  lockRetained:true,maySign:false,mayBroadcast:false
 });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const report=await reconcileTestnetSettlementOrder({orderId:process.argv[2]});
  console.log(JSON.stringify(report,null,2));
  if(!report.candidateForManualLockRecovery)process.exitCode=2;
 }catch(error){console.error("TESTNET_RECONCILIATION_BLOCKED:",error.message);process.exitCode=1;}
}
