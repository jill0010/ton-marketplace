// Read-only acquisition of the new unified V4 order 1 refund locators.
// Index and raw transport are untrusted. No wallet/secret access, config
// changes, signer calls, settlement submission or Mainnet requests.
import {Address,loadAccount,Cell} from "@ton/core";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {fetchCurrentTestnetVaultProof,fetchHistoricalTestnetBlock,decodeRawLiteBytes,normalizeLiteBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {recoverCommittedMainnetRefundAction} from "./v3-mainnet-payment-proof-acquire.mjs";
import {verifyRefundActionToChainBinding} from "./v3-testnet-action-preimage-proof.mjs";
import {TESTED_VAULT_CODE_HASH} from "./v3-testnet-vault-code-parity.mjs";
const p=JSON.parse(readFileSync(new URL("../experiments/single-approval/unified-testnet-order-1-purchase.json",import.meta.url),"utf8"));
const raw=v=>Address.parse(v).toRawString().toLowerCase();
const [marketplace,vault,buyer,owner,verifier,fundingSource]=[p.marketplace,p.vault,p.buyer,p.seller,p.verifier,p.coordinator].map(raw);
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
assert(p.networkGlobalId===-3&&p.purchaseRun===47996969805&&p.orderId==="1"&&p.principal==="200000000"&&!p.maySign&&!p.mayBroadcast,"Wrong archived purchase");
const hex=v=>{assert(typeof v==="string","Missing hash");if(/^[0-9a-f]{64}$/i.test(v))return v.toLowerCase();const b=Buffer.from(v,"base64");assert(b.length===32&&b.toString("base64")===v,"Invalid hash");return b.toString("hex")};
const lt=v=>{assert(typeof v==="string"&&/^[1-9][0-9]{0,19}$/.test(v)&&BigInt(v)<(1n<<64n),"Invalid LT");return v};
const seq=v=>{assert(Number.isSafeInteger(v)&&v>0&&v<=0xffffffff,"Invalid block seqno");return v};
const shard=v=>{assert(typeof v==="string","Missing shard");if(/^[a-f0-9]{16}$/i.test(v))return v.toUpperCase();assert(/^-?\d{1,20}$/.test(v),"Invalid shard");const n=BigInt(v);assert(n>=-(1n<<63n)&&n<(1n<<64n),"Shard overflow");return BigInt.asUintN(64,n).toString(16).padStart(16,"0").toUpperCase()};
async function get(url){
 for(let i=0;i<4;i++){
  await sleep(i===0?1250:1500*2**i);
  let r;try{r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{accept:"application/json"}})}catch(e){if(i===3)throw e;continue;}
  if(r.ok)return await r.json();
  if(i===3||![429,500,502,503,504].includes(r.status))throw Error("Read-only Testnet API HTTP "+r.status);
 }
 throw Error("Testnet API unavailable");
}
const tc=(path,params)=>{const u=new URL(path,"https://testnet.toncenter.com");for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));return get(u)};
async function block(wc,sh,number){
 const j=await tc("/api/v2/lookupBlock",{workchain:wc,shard:BigInt.asIntN(64,BigInt("0x"+sh)).toString(),seqno:number});
 const b=j.result;assert(j.ok===true&&b.workchain===wc&&b.seqno===number&&shard(b.shard)===sh,"LookupBlock mismatch");
 return "("+wc+","+sh+","+number+"):"+hex(b.root_hash).toUpperCase()+":"+hex(b.file_hash).toUpperCase();
}
const history=await tc("/api/v3/transactions",{account:vault,limit:20,sort:"desc"});
assert(Array.isArray(history.transactions)&&history.transactions.length<=20,"Invalid Vault history");
const matches=[];
for(const tx of history.transactions){
 if(raw(tx.account)!==vault||!Array.isArray(tx.out_msgs))continue;
 for(const m of tx.out_msgs)if(m.destination&&raw(m.destination)===buyer&&String(m.value)==="200000000")matches.push({tx,hash:hex(m.hash)});
}
assert(matches.length===1,"Unique 0.2 TON refund dispatch unavailable");
const {tx:d,hash:messageHash}=matches[0];
const rec=await tc("/api/v3/transactionsByMessage",{msg_hash:messageHash,direction:"in",limit:10});
assert(Array.isArray(rec.transactions)&&rec.transactions.length===1,"Unique recipient refund transaction unavailable");
const r=rec.transactions[0];
assert(raw(r.account)===buyer&&hex(r.in_msg.hash)===messageHash,"Buyer receipt mismatch");
assert(d.block_ref?.workchain===0&&r.block_ref?.workchain===0,"Wrong shard workchain");
const ds=shard(d.block_ref.shard),rs=shard(r.block_ref.shard);
const dn=seq(d.block_ref.seqno),rn=seq(r.block_ref.seqno);
assert(ds===rs&&dn===rn,"Receipt and dispatch in different shards; existing same-block proof path cannot be reused");
const shardBlock=await block(0,ds,dn);
const dispatch={account:vault,lt:lt(d.lt),hash:hex(d.hash)},receipt={account:buyer,lt:lt(r.lt),hash:hex(r.hash)};
const rawBlock=await fetchHistoricalTestnetBlock({blockId:shardBlock});
const dt=getExactTransactionCellFromBlock(rawBlock,{...dispatch,shardBlock}),rt=getExactTransactionCellFromBlock(rawBlock,{...receipt,shardBlock});
const incoming=rt.transaction.inMessage;
assert(incoming?.info?.type==="internal"&&raw(incoming.info.src.toRawString())===vault,"Wrong refund source");
const b=incoming.body.beginParse();
assert(b.loadUint(32)===0x72730506&&b.loadUintBig(64)===1n&&b.loadUintBig(64)===1n&&b.loadUintBig(64)===1n&&b.loadCoins()===200000000n,"Refund body mismatch");b.endParse();
const candidates=[...new Set([seq(d.mc_block_seqno),seq(r.mc_block_seqno)].flatMap(n=>[n,n-1,n+1,n+2]).filter(n=>n>0))];
const head=await fetchCurrentTestnetVaultProof({account:vault,minMasterchainSeqno:Math.min(...candidates)});
const root=Cell.fromBoc(head.accountStateBytes);assert(root.length===1&&!root[0].isExotic,"Invalid account root");
const a=root[0].beginParse();assert(a.loadBit(),"Vault inactive");const account=loadAccount(a);a.endParse();
assert(raw(account.addr.toRawString())===vault&&account.storage.state.type==="active","Invalid Vault account");
const state=account.storage.state.state;
assert(state.code.hash().toString("hex")===TESTED_VAULT_CODE_HASH,"Wrong Vault code");
const data=state.data.beginParse();assert(raw(data.loadAddress().toRawString())===owner,"Wrong Vault owner");
const identity=data.loadRef().beginParse(),f=identity.loadRef().beginParse(),parties=identity.loadRef().beginParse(),order=identity.loadRef().beginParse();identity.endParse();
assert(raw(f.loadAddress().toRawString())===fundingSource&&raw(f.loadAddress().toRawString())===marketplace&&f.loadInt(32)===-3,"Wrong Vault binding");f.endParse();
assert(raw(parties.loadAddress().toRawString())===verifier&&raw(parties.loadAddress().toRawString())===buyer,"Wrong Vault parties");parties.endParse();
assert(order.loadUintBig(64)===1n&&order.loadUintBig(256)>0n,"Wrong Vault order");order.endParse();
const bal=data.loadRef().beginParse();
assert(bal.loadCoins()===200000000n&&bal.loadCoins()===0n&&bal.loadCoins()===200000000n&&bal.loadCoins()===0n,"Vault not awaiting refund settlement");
const op=data.loadRef().beginParse();assert(op.loadUintBig(64)===1n&&op.loadUintBig(64)===1n&&op.loadUintBig(256)===0n,"Wrong Vault operation");
const dispatchTemplateHash=op.loadUintBig(256).toString(16).padStart(64,"0");assert(op.loadUint(8)===2,"Vault already advanced");
const phase=dt.transaction.description;assert(phase.type==="generic"&&phase.actionPhase,"Missing dispatch commitment");
const c5=recoverCommittedMainnetRefundAction({message:incoming,storedTemplateHash:dispatchTemplateHash,vault,actionListHash:phase.actionPhase.actionListHash.toString(16).padStart(64,"0")});
const receiptBodyHash=incoming.body.hash().toString("hex");
verifyRefundActionToChainBinding({dispatchTransactionCell:dt.transactionCell,receiptTransactionCell:rt.transactionCell,actionListBoc:c5,storedTemplateHash:dispatchTemplateHash,source:vault,buyer,amountNano:"200000000",receiptBodyHash,actualMessageHash:messageHash});
let anchor=null;
for(const n of candidates){
 const mc=await block(-1,"8000000000000000",n),[short,rh,fh]=mc.split(":");
 const target=short.slice(0,-1)+","+rh+","+fh+")";
 const j=await get("https://testnet.tonapi.io/v2/liteserver/get_block/"+encodeURIComponent(target));
 assert(normalizeLiteBlock(j.id,-1)===mc,"MC transport mismatch");
 const bytes=decodeRawLiteBytes(j.data);
 if([vault,buyer].every(account=>verifyRefundShardDescriptor(bytes,mc,shardBlock,account).exactDescriptorMatched)){anchor={seqno:n,rootHash:rh.toLowerCase(),fileHash:fh.toLowerCase()};break;}
}
assert(anchor,"Exact MC shard descriptor unavailable");
console.log(JSON.stringify({networkGlobalId:-3,orderId:"1",marketplace,vault,buyer,owner,verifier,fundingSource,principal:"200000000",operationId:"1",queryId:"1",epoch:1,dispatchTemplateHash,dispatch,receipt,messageHash,receiptBodyBocHex:incoming.body.toBoc().toString("hex"),receiptBodyHash,shardBlock,masterchainCandidates:[anchor],c5Base64:c5.toString("base64"),c5Sha256:createHash("sha256").update(c5).digest("hex"),exactMessageAndC5Matched:true,masterchainFinalityVerified:false,currentVaultProofVerified:false,maySign:false,mayBroadcast:false},null,2));
