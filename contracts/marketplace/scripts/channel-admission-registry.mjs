// Offline candidate identity registry. No deployment, signing or payment authority.
import {createHmac} from "node:crypto";
import {Cell,Dictionary,beginCell,contractAddress} from "@ton/core";
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const chat=x=>typeof x==="string"&&/^-[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)>=-(1n<<63n);
export function deriveAdmissionIdentity(chatId,policy,code,namespaceKey){
 check(chat(chatId),"Canonical Telegram chat ID required");
 check(policy?.networkGlobalId===-3&&policy.mayDeploy===false&&policy.mayBroadcast===false,"Disabled test candidate only");
 check(Buffer.isBuffer(namespaceKey)&&namespaceKey.length===32&&namespaceKey.some(x=>x!==0),"Private stable namespace key required");
 check(code instanceof Cell&&!code.isExotic&&hash(policy.codeHash)&&code.hash().toString("hex")===policy.codeHash,"Pinned code required");
 check(Array.isArray(policy.validators)&&policy.validators.length===3&&policy.validators.every(hash)&&new Set(policy.validators).size===3,"Three distinct keys required");
 // Stable across seller, username, type, price, epoch and buyer changes.
 const commitment=createHmac("sha256",namespaceKey).update("freegment:telegram:asset:v1:"+chatId).digest("hex");
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 policy.validators.forEach((k,i)=>keys.set(i,BigInt("0x"+k)));
 const refunds=beginCell().storeBit(false).storeBit(false).storeBit(false).storeCoins(0).storeCoins(0).storeCoins(0).storeCoins(0).endCell();
 const empty=beginCell().endCell();
 const data=beginCell().storeUint(BigInt("0x"+commitment),256).storeInt(-3,32).storeDict(keys).storeUint(0,64).storeBit(false).storeRef(empty).storeRef(empty).storeUint(0,64).storeCoins(0).storeCoins(0).storeUint(0,64).storeRef(refunds).endCell();
 return Object.freeze({chatId,networkGlobalId:-3,assetCommitment:commitment,address:contractAddress(0,{code,data}).toRawString(),codeHash:policy.codeHash,dataHash:data.hash().toString("hex"),mayDeploy:false,maySign:false,mayBroadcast:false});
}
// Pure reconciliation only: caller must provide an authoritative, complete registry.
// Never interpret an absent record as authorization to create or deploy.
export function reviewAdmissionRegistry(candidate,records){
 check(candidate?.networkGlobalId===-3&&chat(candidate.chatId)&&candidate.mayDeploy===false&&candidate.mayBroadcast===false&&hash(candidate.assetCommitment)&&hash(candidate.codeHash)&&hash(candidate.dataHash)&&/^0:[a-f0-9]{64}$/.test(candidate.address),"Invalid candidate");
 check(Array.isArray(records),"Registry snapshot required");
 const matches=records.filter(r=>r?.networkGlobalId===-3&&(r.chatId===candidate.chatId||r.assetCommitment===candidate.assetCommitment||r.address===candidate.address));
 const status=matches.length===0?"unregistered":matches.length===1&&["chatId","assetCommitment","address","codeHash","dataHash"].every(k=>matches[0][k]===candidate[k])?"matched":"conflict";
 return Object.freeze({status,mayDeploy:false,maySign:false,mayBroadcast:false});
}
