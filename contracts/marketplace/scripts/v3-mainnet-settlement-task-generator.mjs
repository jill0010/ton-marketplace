// S09 mainnet order producer: reuse the existing resident assembly worker.
// Input facts come from a separately pinned operator order policy, never
// from the relay or a customer's unsigned request. This only enqueues tasks;
// each validator must independently authenticate chain evidence before signing.
import {readFileSync,readdirSync,lstatSync,writeFileSync,openSync,closeSync,unlinkSync,chmodSync,renameSync} from "node:fs";
import {resolve,isAbsolute} from "node:path";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {prepareIndependentSettlement} from "./v3-independent-settlement.mjs";

import {mainnetRuntime} from "./v4-mainnet-runtime.mjs";
const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const ORDER=/^[1-9][0-9]{0,19}$/;
const UINT64=0xffff_ffff_ffff_ffffn;
const pinnedFields=["marketplace","vault","buyer","orderId","principal","operationId",
 "queryId","epoch","dispatchTemplateHash","dispatchTransactionHash",
 "dispatchMessageHash","receiptTransactionHash","receiptMessageHash"];
const hashes=["dispatchTemplateHash","dispatchTransactionHash","dispatchMessageHash",
 "receiptTransactionHash","receiptMessageHash"];

export function prepareMainnetReviewTask({fields,expected,config,now=Math.floor(Date.now()/1000)}={}){
 if(config?.networkGlobalId!==-239||config?.mode!=="assemble-only"||
    !RAW.test(config.marketplace??"")||!Number.isSafeInteger(config.epoch)||config.epoch<1)
  throw Error("Mainnet Marketplace and verifier epoch must be pinned");
 if(expected?.networkGlobalId!==-239||expected?.schemaVersion!==2||
    fields?.networkGlobalId!==-239||fields?.schemaVersion!==2||
    !RAW.test(expected.marketplace??"")||expected.marketplace!==config.marketplace||
    !RAW.test(expected.vault??"")||!RAW.test(expected.buyer??"")||
    !ORDER.test(String(expected.orderId??""))||
    BigInt(expected.orderId)>UINT64||
    expected.principal!=="200000000"||
    !Number.isSafeInteger(expected.epoch)||expected.epoch!==config.epoch||
    !Number.isSafeInteger(expected.minMasterchainSeqno)||expected.minMasterchainSeqno<1)
  throw Error("Missing independently pinned Mainnet order and reserve policy");
 for(const field of hashes)
  if(!HASH.test(expected[field]??"")||/^0+$/.test(expected[field]))
   throw Error("Missing pinned Mainnet receipt commitment: "+field);
 for(const field of ["operationId","queryId"])
  if(!ORDER.test(String(expected[field]??""))||BigInt(expected[field])>UINT64)
   throw Error("Invalid pinned Mainnet "+field);
 if(!Number.isSafeInteger(now)||now<1||
    !ORDER.test(String(fields.expiresAt??""))||
    BigInt(fields.expiresAt)<=BigInt(now+120)||
    BigInt(fields.expiresAt)>BigInt(now+900))
  throw Error("Mainnet unsigned candidate needs a fresh bounded expiry");
 const prepared=prepareIndependentSettlement(fields);
 const statement=inspectNetworkStatementBoc(prepared.statementBoc,-239,now);
 if(statement.schemaVersion!==2||statement.epoch!==config.epoch)
  throw Error("Mainnet statement epoch or schema mismatch");
 for(const field of pinnedFields)
  if(String(expected[field])!==String(statement[field]))
   throw Error("Mainnet candidate differs from pinned order: "+field);
 if(statement.masterchainSeqno<expected.minMasterchainSeqno)
  throw Error("Mainnet receipt anchor below pinned Masterchain minimum");
 return Object.freeze({networkGlobalId:-239,statementBoc:prepared.statementBoc,
  statementHash:statement.statementHash,marketplace:statement.marketplace,
  vault:statement.vault,orderId:statement.orderId,expiresAt:statement.expiresAt,
  maySign:false,mayBroadcast:false});
}

export async function enqueueMainnetReviewTask({
 fields,expected,config,token,resolveOrderVault,now=Math.floor(Date.now()/1000),
 fetcher=fetch,currentTime=()=>Math.floor(Date.now()/1000),
 evidence=null,evidenceDestinations=null,acquireCurrentEvidence=null,
 acquireHistoricalEvidence=null
}={}){
 if(typeof token!=="string"||token.length<32||token.length>256||token.startsWith("REPLACE_"))
  throw Error("Configured Mainnet relay admin token required");
 if(typeof resolveOrderVault!=="function"||typeof fetcher!=="function")
  throw Error("Mainnet order Vault resolver and relay connection required");
 const task=prepareMainnetReviewTask({fields,expected,config,now});
 const identity=Object.freeze({networkGlobalId:-239,marketplace:task.marketplace,
  vault:task.vault,orderId:task.orderId});
 const bound=await resolveOrderVault(identity);
 if(bound?.matched!==true||bound.networkGlobalId!==-239||
    bound.marketplace!==task.marketplace||bound.vault!==task.vault||
    bound.orderId!==task.orderId)
  throw Error("Mainnet order Vault not corroborated on Marketplace");
 // Recheck validity immediately before handing the candidate to the
 // resident relay. Marketplace lookup can be slow; stale statements must not
 // occupy the signing queue even if they were fresh at the start of the scan.
 const enqueueTime=currentTime();
 if(!Number.isSafeInteger(enqueueTime)||enqueueTime<now-30)
  throw Error("Invalid Mainnet candidate queue clock");
 if(enqueueTime>now+30){
  // A statement already past its expiry fails closed with this explicit
  // producer error; the inspector handles malformed/forged statement data.
  if(BigInt(task.expiresAt)<=BigInt(enqueueTime+120))
   throw Error("Mainnet candidate expired while resolving Marketplace order");
  const fresh=inspectNetworkStatementBoc(task.statementBoc,-239,enqueueTime);
  if(fresh.statementHash!==task.statementHash)
   throw Error("Mainnet candidate changed while resolving Marketplace order");
 }
 // Once the exact on-chain order Vault binding has been corroborated,
 // prepare the same immutable evidence bytes for all three validators and
 // the submitter. This step is purely a file handoff, not finality approval.
 if(evidence!==null||evidenceDestinations!==null){
  if(evidence===null||evidenceDestinations===null)
   throw Error("Incomplete Mainnet evidence distribution");
  let record=evidence;
  if(acquireHistoricalEvidence!==null){
   if(typeof acquireHistoricalEvidence!=="function")
    throw Error("Invalid Mainnet historical evidence source");
   const [dispatch,receipt]=await Promise.all([
    acquireHistoricalEvidence({
     account:task.vault,masterchainBlock:evidence.dispatch?.masterchainBlock,
     shardBlock:evidence.dispatch?.shardBlock,
     transactionLt:evidence.dispatch?.transactionLt,withAccount:true
    }),
    acquireHistoricalEvidence({
     account:expected.buyer,masterchainBlock:evidence.receipt?.masterchainBlock,
     shardBlock:evidence.receipt?.shardBlock,
     transactionLt:evidence.receipt?.transactionLt,withAccount:false
    })
   ]);
   for(const [part,snapshot,account] of [
    ["dispatch",dispatch,task.vault],["receipt",receipt,expected.buyer]
   ]){
    if(snapshot?.networkGlobalId!==-239||
       snapshot.account!==account||
       snapshot.maySign!==false||snapshot.mayBroadcast!==false||
       snapshot.masterchainBlock!==evidence[part]?.masterchainBlock||
       snapshot.shardBlock!==evidence[part]?.shardBlock||
       snapshot.transactionLt!==evidence[part]?.transactionLt)
     throw Error("Mainnet historical proof source mismatches pinned "+part);
   }
   // Transport-only markers are not part of the signed proof schema.
   // Retain the independently pinned transaction locators and the original
   // C5/receipt preimages; never let RPC response metadata overwrite them.
   const {networkGlobalId:dn,account:da,maySign:ds,mayBroadcast:db,...dispatchProof}=dispatch;
   const {networkGlobalId:rn,account:ra,maySign:rs,mayBroadcast:rb,...receiptProof}=receipt;
   record={...record,dispatch:{...evidence.dispatch,...dispatchProof},
    receipt:{...evidence.receipt,...receiptProof}};
  }
  if(acquireCurrentEvidence!==null){
   if(typeof acquireCurrentEvidence!=="function")
    throw Error("Invalid Mainnet current evidence source");
   const snapshot=await acquireCurrentEvidence({
    account:task.vault,minMasterchainSeqno:expected.minMasterchainSeqno
   });
   if(snapshot?.networkGlobalId!==-239||
      snapshot.account!==task.vault||
      snapshot.maySign!==false||snapshot.mayBroadcast!==false||
      !snapshot.current||typeof snapshot.current!=="object")
    throw Error("Mainnet current Account proof source differs from pinned order");
   record={...record,current:snapshot.current};
  }
  distributeMainnetSettlementEvidence({
   task,record,policy:{
    orders:{[task.orderId]:expected}
   },config,destinations:evidenceDestinations,now:enqueueTime
  });
 }
 const response=await fetcher(mainnetRuntime(config.marketplace).relayUrl+"/tasks",{
  method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},
  body:JSON.stringify({statementBoc:task.statementBoc,statementHash:task.statementHash}),
  redirect:"error",signal:AbortSignal.timeout(10000)
 });
 if(!response||typeof response.status!=="number")
  throw Error("Invalid Mainnet relay response");
 let reply;
 try{reply=await response.json();}catch{throw Error("Mainnet relay response is not JSON");}
 if(response.status===400&&reply?.error==="duplicate task")
  return Object.freeze({orderId:task.orderId,id:task.statementHash,duplicate:true,
   networkGlobalId:-239,maySign:false,mayBroadcast:false});
 if(response.status!==201||reply?.id!==task.statementHash)
  throw Error("Mainnet relay rejected or mismatched order task");
 return Object.freeze({orderId:task.orderId,id:task.statementHash,duplicate:false,
  networkGlobalId:-239,maySign:false,mayBroadcast:false});
}

// Read exact, payment-indexed Mainnet order identities through the existing
// scoped Supabase operator endpoint. Database rows are DISCOVERY ONLY:
// each candidate must still match separate local statement policy, live
// Marketplace/Vault binding and independent chain proof.
export async function enqueueIndexedMainnetOrders({
 endpoint,anonKey,operatorToken,policy,config,token,
 resolveOrderVault,evidenceDirectory,evidenceDestinations,
 acquireCurrentEvidence=null,acquireHistoricalEvidence=null,acquireIndexedEvidence=null,
 fetcher=fetch,enqueue=enqueueMainnetReviewTask,
 now=Math.floor(Date.now()/1000)
}={}){
 const url=new URL(endpoint);
 if(url.protocol!=="https:"||
    !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)||
    url.pathname!=="/functions/v1/admin-reconcile-v3-mainnet-orders"||
    url.port||url.search||url.hash||url.username||url.password)
  throw Error("Unexpected Mainnet indexed order endpoint");
 if(typeof anonKey!=="string"||anonKey.length<20||
    typeof operatorToken!=="string"||operatorToken.length<32||
    typeof fetcher!=="function"||typeof enqueue!=="function"||
    policy?.networkGlobalId!==-239||
    policy?.mode!=="mainnet-order-task-producer"||
    policy.marketplace!==config?.marketplace||
    policy.epoch!==config.epoch||
    !policy.orders||typeof policy.orders!=="object"||
    !isAbsolute(evidenceDirectory??"")||
    /testnet/i.test(evidenceDirectory)||
    !Array.isArray(evidenceDestinations)||
    typeof resolveOrderVault!=="function")
  throw Error("Pinned Mainnet order producer, evidence and operator authorization required");
 const response=await fetcher(url.toString(),{
  method:"POST",
  headers:{"content-type":"application/json",apikey:anonKey,
   authorization:"Bearer "+anonKey,"x-v3-reconcile-token":operatorToken},
  body:JSON.stringify({mode:"settlement_candidates",...(mainnetRuntime(config.marketplace).version==="v4"?{chain_version:"v4-mainnet"}:{})}),
  redirect:"error",signal:AbortSignal.timeout(25000)
 });
 if(!response?.ok)throw Error("Mainnet indexed order HTTP "+response?.status);
 const data=await response.json();
 if(data?.success!==true||data.networkGlobalId!==-239||
    data.marketplace!==config.marketplace||
    data.maySign!==false||data.mayBroadcast!==false||
    !Array.isArray(data.orders)||data.orders.length>20)
  throw Error("Untrusted Mainnet indexed order list");
 const seen=new Set(),results=[];
 for(const order of data.orders){
  const orderId=order?.chainOrderId;
  if(typeof orderId!=="string"||!ORDER.test(orderId)||
     BigInt(orderId)>UINT64||seen.has(orderId)||
     order.networkGlobalId!==-239||
     order.marketplace!==config.marketplace||
     !RAW.test(order.buyer??"")||
     !HASH.test(order.paymentTxHash??"")||
     !["observed","finalized"].includes(order.paymentState)||
     order.maySign!==false||order.mayBroadcast!==false)
   throw Error("Untrusted or duplicated Mainnet indexed order identity");
  seen.add(orderId);
  try{
   // A release-wide, explicitly opted-in policy can discover a new paid
   // order without requiring an operator to hand-write policy.orders[id].
   // Discovery never authorizes signing: the independently checked chain
   // binding, authenticated Lite Client evidence and signer policies remain
   // mandatory. Observed (non-finalized) payments cannot use this path.
   const manualExpected=Object.hasOwn(policy.orders,orderId)?
    policy.orders[orderId]:null;
   const automatic=manualExpected===null&&policy.autoIndexedOrders===true;
   if(automatic&&(
      order.paymentState!=="finalized"||
      !Number.isSafeInteger(policy.minMasterchainSeqno)||
      policy.minMasterchainSeqno<1))
    throw Error("Automatic Mainnet order requires finalized payment and pinned Masterchain floor");
   if(!manualExpected&&!automatic)
    throw Error("Mainnet indexed order is not independently pinned");
   // The indexed payment hash is NOT a settlement dispatch or receipt.
   // Never map purchase evidence onto outgoing settlement proof fields.
   // The immutable statement is supplied by the real dispatch/receipt
   // evidence, not fabricated from a database order or the poll timestamp.
   // Its expiry and Masterchain anchor must match the actual proof BOCs.
   const parent=lstatSync(evidenceDirectory);
   if(!parent.isDirectory()||parent.isSymbolicLink()||
      (parent.mode&0o077)!==0)
    throw Error("Unsafe Mainnet indexed evidence directory");
   // Prefer the original order-id handoff. Automatic finalized orders can
   // also reuse a complete proof package stored under its statement hash:
   // the producer no longer needs an operator to rename/copy each file.
   // Never construct a receipt or statement from an indexed payment row.
   const readProof=path=>{
    const file=lstatSync(path);
    if(!file.isFile()||file.isSymbolicLink()||
       (file.mode&0o077)!==0||file.size<50||
       file.size>128*1024*1024)
     throw Error("Unsafe Mainnet indexed order evidence");
    const value=JSON.parse(readFileSync(path,"utf8"));
    if(value?.schemaVersion!==1||value.networkGlobalId!==-239||
       typeof value.statementBoc!=="string"||
       !HASH.test(value.statementHash??""))
     throw Error("Mainnet indexed order evidence missing an exact statement");
    return value;
   };
   const originalPath=resolve(evidenceDirectory,orderId+".json");
   let evidence=null;
   try{
    evidence=readProof(originalPath);
   }catch(error){
    if(error.code!=="ENOENT"||!automatic)throw error;
    const entries=readdirSync(evidenceDirectory,{withFileTypes:true})
     .filter(entry=>entry.name.endsWith(".json")&&
       HASH.test(entry.name.slice(0,-5)));
    // Keep a resident 15-second poll bounded. A proof flood cannot trigger
    // unbounded disk reads or silently select an ambiguous statement.
    if(entries.length>32)throw Error("Too many Mainnet proof candidates");
    for(const entry of entries){
     if(!entry.isFile())throw Error("Unsafe Mainnet indexed proof entry");
     const candidate=readProof(resolve(evidenceDirectory,entry.name));
     if(entry.name!==candidate.statementHash+".json")
      throw Error("Mainnet proof filename/hash mismatch");
     let parsed;
     try{parsed=inspectNetworkStatementBoc(candidate.statementBoc,-239,now);}
     catch{continue;} // Expired/irrelevant statements cannot enter the queue.
     if(parsed.statementHash!==candidate.statementHash)
      throw Error("Mainnet proof statement hash mismatch");
     if(parsed.orderId!==orderId||parsed.marketplace!==config.marketplace||
        parsed.buyer!==order.buyer)continue;
     // Do not keep reusing a statement that cannot meet the queue's
     // remaining-lifetime gate. Obtain a fresh exact refund package instead.
     if(BigInt(parsed.expiresAt)<=BigInt(now+120))continue;
     if(evidence!==null)
      throw Error("Ambiguous Mainnet indexed order proof packages");
     evidence=candidate;
    }
    if(evidence===null&&typeof acquireIndexedEvidence==="function"){
     evidence=await acquireIndexedEvidence({order,config,policy,now});
     const candidate=inspectNetworkStatementBoc(evidence?.statementBoc,-239,now);
     if(evidence.schemaVersion!==1||evidence.networkGlobalId!==-239||
        candidate.statementHash!==evidence.statementHash||candidate.orderId!==orderId||
        candidate.marketplace!==config.marketplace||candidate.buyer!==order.buyer)
      throw Error("Acquired Mainnet refund evidence identity mismatch");
     const raw=JSON.stringify(evidence);
     if(Buffer.byteLength(raw)>128*1024*1024)throw Error("Oversized Mainnet acquired refund evidence");
     const dest=resolve(evidenceDirectory,candidate.statementHash+".json");
     const temp=dest+".acquire-"+process.pid;
     const fd=openSync(temp,"wx",0o600);
     try{try{writeFileSync(fd,raw);}finally{closeSync(fd);}renameSync(temp,dest);}
     catch(error){try{unlinkSync(temp);}catch{}throw error;}
    }
    if(evidence===null)
     throw Error("No matching original Mainnet settlement proof for indexed order");
   }
   const statement=inspectNetworkStatementBoc(evidence.statementBoc,-239,now);
   if(statement.orderId!==orderId||statement.marketplace!==config.marketplace||
      statement.buyer!==order.buyer||
      statement.statementHash!==evidence.statementHash)
    throw Error("Mainnet indexed order statement does not match observed buyer");
   // In automatic mode the complete original statement and its historical
   // proof package supply the candidate facts. Never map the indexed
   // payment hash to a dispatch/receipt hash or synthesize an expiry.
   // A global operator-pinned Masterchain floor stops replay of old data.
   const expected=automatic?{
    ...Object.fromEntries(pinnedFields.map(field=>[field,statement[field]])),
    networkGlobalId:-239,schemaVersion:2,
    minMasterchainSeqno:policy.minMasterchainSeqno
   }:manualExpected;
   if(String(expected.orderId)!==orderId||expected.buyer!==order.buyer)
    throw Error("Mainnet indexed order policy differs from finalized buyer");
   const fields={
    ...expected,networkGlobalId:-239,schemaVersion:2,
    masterchainSeqno:statement.masterchainSeqno,
    expiresAt:statement.expiresAt
   };
   const task=prepareMainnetReviewTask({fields,expected,config,now});
   if(task.statementHash!==evidence.statementHash||
      task.statementBoc!==evidence.statementBoc)
    throw Error("Mainnet indexed order statement differs from pinned policy");
   const submitted=await enqueue({fields,expected,config,token,
    resolveOrderVault,now,evidence,evidenceDestinations,
    acquireCurrentEvidence,acquireHistoricalEvidence});
   if(submitted?.orderId!==orderId||submitted.networkGlobalId!==-239||
      submitted.maySign!==false||submitted.mayBroadcast!==false||
      !HASH.test(submitted.id??""))
    throw Error("Invalid Mainnet indexed producer outcome");
   results.push({orderId,queued:true,duplicate:submitted.duplicate===true});
  }catch(error){
   results.push({orderId,queued:false,error:error.message});
  }
 }
 return results;
}

// S09 production handoff: one already prepared, statement-bound proof package
// is delivered to three existing isolated signer accounts and the submitter.
// This does not claim the proof authentic; each signer and the submitter
// separately recompute the full Mainnet Merkle/Lite Client verification.
// The package is immutable, has no signing flags, and is never sent to a
// signer whose independently pinned order policy does not match.
export function distributeMainnetSettlementEvidence({
 task,record,policy,config,destinations,now=Math.floor(Date.now()/1000)
}={}){
 if(!task||!record||!policy||!config||
    task.networkGlobalId!==-239||record.schemaVersion!==1||
    record.networkGlobalId!==-239||
    typeof task.statementHash!=="string"||!HASH.test(task.statementHash)||
    record.statementHash!==task.statementHash||
    typeof record.statementBoc!=="string"||
    record.statementBoc!==task.statementBoc||
    !RAW.test(task.marketplace??"")||task.marketplace!==config.marketplace||
    !RAW.test(task.vault??"")||
    !ORDER.test(String(task.orderId??""))||
    !Object.hasOwn(policy.orders??{},task.orderId))
  throw Error("Mainnet evidence is not bound to an independently pinned order");
 const parsed=inspectNetworkStatementBoc(record.statementBoc,-239,now);
 if(parsed.statementHash!==task.statementHash||
    parsed.marketplace!==task.marketplace||
    parsed.vault!==task.vault||parsed.orderId!==task.orderId||
    parsed.epoch!==config.epoch)
  throw Error("Mainnet evidence statement identity mismatch");
 if(!Array.isArray(destinations)||destinations.length!==4||
    new Set(destinations).size!==4)
  throw Error("Three Mainnet signers and independent submitter required");
 const fields=["dispatch","receipt","current"];
 for(const field of fields){
  const data=record[field];
  if(!data||typeof data!=="object"||Array.isArray(data))
   throw Error("Missing Mainnet "+field+" proof source");
  for(const key of field==="dispatch"?
   ["masterchainBlock","masterchainBoc","shardBlock","shardBoc","transactionLt","accountProofBoc","accountBoc"]:
   field==="receipt"?
   ["masterchainBlock","masterchainBoc","shardBlock","shardBoc","transactionLt"]:
   ["masterchainBlock","masterchainBoc","shardBlock","accountProofBoc","accountBoc"]){
   if(typeof data[key]!=="string"||data[key].length===0)
    throw Error("Missing Mainnet "+field+"."+key);
  }
 }
 if(typeof record.actionListBoc!=="string"||
    typeof record.receiptBodyHash!=="string"||
    !HASH.test(record.receiptBodyHash))
  throw Error("Missing Mainnet action/receipt evidence");
 const raw=JSON.stringify(record);
 if(Buffer.byteLength(raw)>128*1024*1024)
  throw Error("Oversized Mainnet evidence package");
 // Verify every output directory and any preexisting artifact BEFORE
 // creating a single new file; a partial distribution never authorizes
 // signing, and no existing statement evidence is overwritten.
 const outputs=destinations.map(dir=>{
  if(typeof dir!=="string"||!isAbsolute(dir)||/testnet/i.test(dir))
   throw Error("Isolated Mainnet evidence path required");
  const stat=lstatSync(dir);
  // An isolated 0700 directory is accepted; the production handoff uses
  // a shared group-readable, non-writable 0750 directory. Proof bytes are
  // public-chain material, never signer seeds or transaction authorization.
  if(!stat.isDirectory()||stat.isSymbolicLink()||
     (stat.mode&0o007)!==0||(stat.mode&0o020)!==0||
     (stat.mode&0o070)!==0&&
      ((stat.mode&0o070)!==0o050||
       !process.getgroups?.().includes(stat.gid)))
   throw Error("Unsafe Mainnet evidence directory");
  const path=resolve(dir,task.statementHash+".json");
  let existing=false,refresh=false;
  try{
   const st=lstatSync(path);
   if(!st.isFile()||st.isSymbolicLink()||
      (st.mode&0o007)!==0||(st.mode&0o030)!==0||
      st.size>128*1024*1024)
    throw Error("Unsafe Mainnet evidence already staged");
   const oldBytes=readFileSync(path,"utf8");
   existing=oldBytes===raw;
   if(!existing){
    const previous=JSON.parse(oldBytes);
    // A current head must be refreshed during continuous 24/7 operations,
    // but an existing immutable historical receipt/dispatch is NEVER changed.
    const historical=value=>{
     const {current,...pinned}=value;
     return JSON.stringify(pinned);
    };
    if(historical(previous)!==historical(record))
     throw Error("Conflicting Mainnet historical evidence already staged");
    refresh=true;
   }
  }catch(error){if(error.code!=="ENOENT")throw error;}
  return {path,existing,refresh};
 });
 const created=[],staging=[];
 try{
  for(const item of outputs){
   if(item.existing)continue;
   const target=item.refresh?
    item.path+".refresh-"+process.pid:item.path;
   const fd=openSync(target,"wx",0o600);
   staging.push(target);
   try{writeFileSync(fd,raw);}finally{closeSync(fd);}
   // The isolated signers may read complete bytes but never write them.
   chmodSync(target,0o640);
   if(item.refresh)renameSync(target,item.path);
   else created.push(item.path);
   staging.pop();
  }
 }catch(error){
  for(const path of staging)try{unlinkSync(path);}catch{}
  for(const path of created)try{unlinkSync(path);}catch{}
  throw error;
 }
 return Object.freeze({networkGlobalId:-239,orderId:task.orderId,
  statementHash:task.statementHash,distributed:outputs.length,
  maySign:false,mayBroadcast:false});
}

// Called by the existing resident Mainnet assembly process when an operator
// has configured an order policy and deposited immutable receipt candidates.
// The inbox cannot change the policy or trigger signing/broadcasting.
export async function processMainnetSettlementInbox({
 inbox,policy,config,token,resolveOrderVault,enqueue=enqueueMainnetReviewTask,
 evidenceDirectory=null,evidenceDestinations=null,acquireCurrentEvidence=null,
 acquireHistoricalEvidence=null,
 now=Math.floor(Date.now()/1000)
}={}){
 if(typeof inbox!=="string"||!isAbsolute(inbox)||/testnet/i.test(inbox))
  throw Error("Isolated Mainnet producer inbox required");
 const stat=lstatSync(inbox);
 if(!stat.isDirectory()||stat.isSymbolicLink()||(stat.mode&0o022)!==0)
  throw Error("Mainnet producer inbox must be a private real directory");
 if(policy?.networkGlobalId!==-239||policy.mode!=="mainnet-order-task-producer"||
    policy.marketplace!==config?.marketplace||policy.epoch!==config.epoch||
    !policy.orders||typeof policy.orders!=="object"||Array.isArray(policy.orders))
  throw Error("Pinned Mainnet producer policy required");
 if(typeof token!=="string"||token.length<32||typeof resolveOrderVault!=="function")
  throw Error("Mainnet producer relay and chain resolver required");
 // Consume only canonical order-id filenames. A symlink, directory or other
 // unexpected candidate-shaped entry must fail closed rather than disappear
 // from the producer scan and silently leave a payable order unprocessed.
 const entries=readdirSync(inbox,{withFileTypes:true});
 const candidateEntries=entries.filter(entry=>entry.name.endsWith(".json")&&
   ORDER.test(entry.name.slice(0,-5)));
 if(candidateEntries.some(entry=>!entry.isFile()))
  throw Error("Unsafe Mainnet order inbox entry");
 // Process numerically so a later large order ID cannot starve newly
 // indexed earlier orders when the relay or chain lookup is temporarily slow.
 // Order IDs are decimal uint64, so compare as BigInt rather than strings.
 const names=candidateEntries.map(entry=>entry.name).sort((a,b)=>{
  const left=BigInt(a.slice(0,-5)),right=BigInt(b.slice(0,-5));
  return left<right?-1:left>right?1:0;
 });
 if(names.length>100)throw Error("Mainnet producer inbox too large");
 const results=[];
 for(const name of names){
  const orderId=name.slice(0,-5);
  try{
   if(!Object.hasOwn(policy.orders,orderId))throw Error("Mainnet order not pinned in producer policy");
   const path=resolve(inbox,name);
   const file=lstatSync(path);
   if(!file.isFile()||file.isSymbolicLink()||(file.mode&0o022)!==0||
      file.size<2||file.size>65536)throw Error("Unsafe Mainnet order candidate");
   const candidate=JSON.parse(readFileSync(path,"utf8"));
   if(candidate?.kind!=="mainnet-settlement-candidate/v1"||
      String(candidate.fields?.orderId)!==orderId)
    throw Error("Mainnet candidate order identity mismatch");
   let evidence=null;
   if(evidenceDirectory!==null||evidenceDestinations!==null){
    if(typeof evidenceDirectory!=="string"||!isAbsolute(evidenceDirectory)||
       /testnet/i.test(evidenceDirectory)||!Array.isArray(evidenceDestinations))
     throw Error("Incomplete isolated Mainnet evidence source");
    const source=lstatSync(evidenceDirectory);
    if(!source.isDirectory()||source.isSymbolicLink()||
       (source.mode&0o077)!==0)
     throw Error("Unsafe Mainnet evidence source directory");
    const prepared=prepareMainnetReviewTask({
     fields:candidate.fields,expected:policy.orders[orderId],config,now
    });
    const evidencePath=resolve(evidenceDirectory,prepared.statementHash+".json");
    const proof=lstatSync(evidencePath);
    if(!proof.isFile()||proof.isSymbolicLink()||
       (proof.mode&0o077)!==0||
       proof.size<50||proof.size>128*1024*1024)
     throw Error("Unsafe Mainnet evidence input file");
    evidence=JSON.parse(readFileSync(evidencePath,"utf8"));
   }
   const item=await enqueue({fields:candidate.fields,expected:policy.orders[orderId],
    config,token,resolveOrderVault,now,evidence,evidenceDestinations,
    acquireCurrentEvidence,acquireHistoricalEvidence});
   if(item.orderId!==orderId||item.networkGlobalId!==-239||
      item.maySign!==false||item.mayBroadcast!==false||
      !HASH.test(item.id??""))
    throw Error("Unexpected Mainnet unsigned producer result");
   results.push({orderId,queued:true,duplicate:item.duplicate===true});
  }catch(error){
   results.push({orderId,queued:false,error:error.message});
  }
 }
 return results;
}
