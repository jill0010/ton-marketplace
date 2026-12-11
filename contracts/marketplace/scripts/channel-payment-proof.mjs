// Reuse the pinned native Testnet Lite Client and exact shard-block parser.
// Historical payment proof only: no DB writes, wallet, signing or broadcast.
import {Cell,beginCell,Dictionary,loadAccount} from "@ton/core";
import {readFileSync,statSync} from "node:fs";
import {isAbsolute} from "node:path";
import {createHash} from "node:crypto";
import {buildChannelCandidate,inspectChannelPaymentCells,inspectVersionedChannelPaymentCells} from "./channel-escrow-candidate.mjs";
import {buildChannelV2Candidate} from "./channel-escrow-v2.mjs";
import {verifyTestnetShardAccount} from "./v3-testnet-shard-proof.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
const hash=c=>c.hash().toString("hex");
const require=(ok,msg)=>{if(!ok)throw Error(msg)};
const hex=/^[0-9a-f]{64}$/;
function readBounded(path,max){
 require(typeof path==="string"&&isAbsolute(path),"Absolute local evidence file required");
 const st=statSync(path);require(st.isFile()&&st.size>0&&st.size<=max,"Evidence file size invalid");
 const bytes=readFileSync(path);require(bytes.length>0&&bytes.length<=max,"Evidence size changed");
 return bytes;
}
export function expectedFundedChannelData(candidate,fundedAt){
 require(candidate?.networkGlobalId===-3&&Number.isSafeInteger(fundedAt)&&fundedAt>0&&fundedAt<=candidate.payUntil,"Invalid funded timestamp");
 const src=candidate.stateInit.data.beginParse();
 const parties=src.loadRef(),terms=src.loadRef();
 const keys=src.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 require(keys.size===3&&src.loadUint(8)===0&&src.loadUintBig(64)===0n&&src.loadUintBig(256)===0n,"Invalid initial storage");
 src.endParse();
 return beginCell().storeRef(parties).storeRef(terms).storeDict(keys).storeUint(1,8).storeUint(fundedAt,64).storeUint(0,256).endCell();
}
export function inspectChannelFundedPostState(candidate,transaction,accountBytes){
 require(candidate?.networkGlobalId===-3&&Buffer.isBuffer(accountBytes)&&accountBytes.length>0&&accountBytes.length<=8*1024*1024,"Invalid post-state");
 const roots=Cell.fromBoc(accountBytes);
 require(roots.length===1&&!roots[0].isExotic&&Buffer.isBuffer(transaction?.stateUpdate?.newHash)&&roots[0].hash().equals(transaction.stateUpdate.newHash),"Account differs from transaction post-state");
 const s=roots[0].beginParse();require(s.loadBit(),"Account absent");
 const a=loadAccount(s);s.endParse();
 require(a.addr.toRawString()===candidate.vault&&a.storage.state.type==="active","Vault account mismatch");
 const init=a.storage.state.state;
 require(init.code&&init.data&&hash(init.code)===candidate.codeHash&&hash(init.data)===hash(expectedFundedChannelData(candidate,transaction.now)),"Funded code or immutable terms mismatch");
 require(a.storage.balance.coins>=BigInt(candidate.totalNano),"Funded balance below order total");
 return {postStateHash:hash(roots[0]),fundedAt:transaction.now,storageMatched:true,mayMarkPaid:false};
}
export function authenticateChannelTransaction(locator,expectedAccount,local){
 require(locator?.account===expectedAccount&&hex.test(locator.hash??""),"Wrong payment account");
 const anchor=verifyTestnetShardAccount({binary:local.binary,config:local.config,serverIndex:local.serverIndex??0,account:expectedAccount,shardBlock:locator.shardBlock,masterchainSeqno:locator.masterchainSeqno,masterchainRootHash:locator.masterchainRootHash,masterchainFileHash:locator.masterchainFileHash});
 require(anchor.networkGlobalId===-3&&anchor.masterchainProofVerified===true&&anchor.shardDescriptorChecked===true&&anchor.account===expectedAccount,"Missing independently authenticated shard");
 const result=getExactTransactionCellFromBlock(readBounded(locator.blockFile,32*1024*1024),{account:expectedAccount,lt:locator.lt,hash:locator.hash,shardBlock:anchor.shardBlock,networkGlobalId:-3});
 return {...result,masterchainBlock:anchor.masterchainBlock};
}
export function verifyHistoricalChannelPayment(args){
 return verifyVersionedPayment(args,1);
}
export function verifyHistoricalChannelV2Payment(args){
 return verifyVersionedPayment(args,2);
}
function verifyVersionedPayment({order,config,proof,local},version){
 require(order?.networkGlobalId===-3&&proof?.networkGlobalId===-3,"Testnet only");
 // Reconstruct from the immutable reservation, not a supplied StateInit or flags.
 require(Number.isSafeInteger(order.quoteCreatedAt)&&Number.isSafeInteger(order.payUntil),"Missing original quote window");
 const candidate=(version===2?buildChannelV2Candidate:buildChannelCandidate)(order,{...config,now:order.quoteCreatedAt});
 require(candidate.vault===proof.vault,"Unexpected vault");
 const buyer=authenticateChannelTransaction(proof.buyer,candidate.buyer,local),vault=authenticateChannelTransaction(proof.vaultTransaction,candidate.vault,local);
 const structural=version===2?inspectVersionedChannelPaymentCells(candidate,buyer.transactionCell,vault.transactionCell,2):inspectChannelPaymentCells(candidate,buyer.transactionCell,vault.transactionCell);
 require(vault.transaction.now>=order.quoteCreatedAt&&buyer.transaction.now>=order.quoteCreatedAt,"Payment predates quote");
 const state=inspectChannelFundedPostState(candidate,vault.transaction,readBounded(proof.accountBocFile,8*1024*1024));
 const fields={orderId:candidate.orderId,networkGlobalId:-3,vault:candidate.vault,buyerTransactionHash:structural.buyerTransactionHash,vaultTransactionHash:structural.vaultTransactionHash,messageHash:structural.messageHash,amountNano:candidate.totalNano,buyerMasterchainBlock:buyer.masterchainBlock,vaultMasterchainBlock:vault.masterchainBlock,postStateHash:state.postStateHash,fundedAt:state.fundedAt};
 if(version===2)Object.assign(fields,{escrowVersion:2,codeHash:candidate.codeHash,dataHash:candidate.dataHash,bodyHash:candidate.bodyHash});
 return Object.freeze({...fields,evidenceHash:createHash("sha256").update(JSON.stringify(fields)).digest("hex"),historicalPaymentAuthenticated:true,latestVaultStateVerified:false,mayMarkPaid:false,maySign:false,mayBroadcast:false});
}
