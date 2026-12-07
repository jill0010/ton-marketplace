// Verify the already-purchased V4 TESTNET order. No keys, wallet or broadcast.
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from "node:fs";
import {resolve,join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {Cell} from "@ton/core";
import {verifyTestnetMasterchainAnchor} from "./v3-testnet-masterchain-proof.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyRefundActionToChainBinding} from "./v3-testnet-action-preimage-proof.mjs";
import {prepareTestnetReviewTask} from "./v3-testnet-settlement-task-generator.mjs";

const o=JSON.parse(readFileSync(new URL("../experiments/single-approval/testnet-order-1-observation.json",import.meta.url),"utf8"));
const [binary,config,shardFile,output]=process.argv.slice(2).map(p=>resolve(p));
if(!output||o.networkGlobalId!==-3||o.orderId!=="1"||o.maySign!==false||o.mayBroadcast!==false)throw Error("V4 Testnet identity required");
const c5=readFileSync(new URL("../evidence/s08-f03-order1/verified-c5.boc",import.meta.url));
const sha=b=>createHash("sha256").update(b).digest("hex");
if(sha(c5)!=="0dfba313c245b22bef31d6ea6da16589b22db6c46521732ea9860feca73ddee7")throw Error("Archived c5 bytes differ");
const shard=readFileSync(shardFile);
const d=getExactTransactionCellFromBlock(shard,{...o.dispatch,shardBlock:o.shardBlock});
const r=getExactTransactionCellFromBlock(shard,{...o.receipt,shardBlock:o.shardBlock});
const receiptBodyHash=Cell.fromBoc(Buffer.from(o.receiptBodyBocHex,"hex"))[0].hash().toString("hex");
// Reuse only the raw action Cell, not the historical order or its proof.
// Its preimage must match this V4 transaction's actual on-chain commitment,
// current order template, beneficiary, amount and exact message pair.
const refund=verifyRefundActionToChainBinding({dispatchTransactionCell:d.transactionCell,receiptTransactionCell:r.transactionCell,actionListBoc:c5,storedTemplateHash:o.dispatchTemplateHash,source:o.vault,buyer:o.buyer,amountNano:o.principal,receiptBodyHash,actualMessageHash:o.messageHash});
if(!refund.templateToExactMessageBindingVerified||!refund.actionListPreimageVerified||refund.maySign!==false)throw Error("V4 c5 verification failed");
console.log("V4_C5_AND_EXACT_MESSAGE_BINDING_VERIFIED: true");
mkdirSync(output,{recursive:true});
const db=join(output,"mc-db");mkdirSync(db,{recursive:true});
function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]);}
let selected=null;
const servers=JSON.parse(readFileSync(config,"utf8")).liteservers;
for(const anchor of o.masterchainCandidates){
 const mc=`(-1,8000000000000000,${anchor.seqno}):${anchor.rootHash.toUpperCase()}:${anchor.fileHash.toUpperCase()}`;
 let bytes;
 for(const i of [6,5,7,4,0,1,2,3].filter(i=>i<servers.length)){
  try{execFileSync(binary,["-C",config,"-D",db,"-i",String(i),"-t","35","-c","getblock "+mc],{timeout:45000,maxBuffer:8*1024*1024,stdio:["ignore","pipe","pipe"]});}catch{}
  const path=files(db).find(p=>sha(readFileSync(p))===anchor.fileHash);
  if(path){bytes=readFileSync(path);break;}
 }
 if(!bytes)continue;
 // The locator API is untrusted: first inspect exact block bytes, then
 // authenticate the selected anchor from the official pinned checkpoint.
 if(![o.vault,o.buyer].every(account=>verifyRefundShardDescriptor(bytes,mc,o.shardBlock,account).exactDescriptorMatched))continue;
 console.log("V4_EXACT_REFUND_SHARD_DESCRIPTOR_MATCHED: "+anchor.seqno);
 // The official checkpoint is more than 43 million masterchain blocks behind
 // this target. Allow the full proof chain to finish; never accept partial
 // chains, substitute a public API claim, or change the trusted checkpoint.
 const proof=verifyTestnetMasterchainAnchor({binary,config,...anchor,serverIndex:6,proofTimeoutSeconds:900,maxServerAttempts:2});
 if(!proof.masterchainProofVerified||proof.networkGlobalId!==-3||proof.masterchainBlock!==mc)throw Error("V4 Masterchain authentication failed");
 writeFileSync(join(output,"refund-masterchain.boc"),bytes,{flag:"wx"});
 selected=anchor;break;
}
if(!selected)throw Error("Exact authenticated V4 refund shard anchor unavailable; no signing");
const expected={schemaVersion:2,networkGlobalId:-3,marketplace:o.marketplace,vault:o.vault,buyer:o.buyer,orderId:o.orderId,principal:o.principal,operationId:o.operationId,queryId:o.queryId,epoch:o.epoch,dispatchTemplateHash:o.dispatchTemplateHash,dispatchTransactionHash:o.dispatch.hash,receiptTransactionHash:o.receipt.hash,dispatchMessageHash:o.messageHash,receiptMessageHash:receiptBodyHash,minMasterchainSeqno:selected.seqno};
const fields={...expected,masterchainSeqno:selected.seqno,expiresAt:Math.floor(Date.now()/1000)+600};
const task=prepareTestnetReviewTask({fields,expected});
const side=x=>({lt:x.lt,shardBlock:o.shardBlock,masterchainSeqno:selected.seqno,masterchainRootHash:selected.rootHash,masterchainFileHash:selected.fileHash});
const evidence={networkGlobalId:-3,testnetOnly:true,dispatch:side(o.dispatch),receipt:side(o.receipt)};
writeFileSync(join(output,"verified-c5.boc"),c5,{flag:"wx"});
writeFileSync(join(output,"order-review-input.json"),JSON.stringify({expected,evidence,task,authenticatedHistoricalFinality:true,templateToExactMessageBindingVerified:true,currentVaultProofVerified:false,maySign:false,mayBroadcast:false},null,2)+"\n",{flag:"wx"});
console.log(JSON.stringify({orderId:o.orderId,vault:o.vault,masterchainSeqno:selected.seqno,authenticatedHistoricalFinality:true,templateToExactMessageBindingVerified:true,unsignedStatementPrepared:true,currentVaultProofVerified:false,maySign:false,mayBroadcast:false}));
