// Offline/read-only auction integration. No keys, RPC, signing, or broadcasting.
// All snapshots supplied here must be independently authenticated by the caller.
// A boolean or a hash field is not a proof. Never use these helpers as release approval.
import {Address, beginCell, Cell, contractAddress} from "@ton/core";
const RAW = /^0:[a-f0-9]{64}$/;
const HASH = /^[a-f0-9]{64}$/;
const U64 = (1n<<64n)-1n;
const MAX = 1000000000000000000n;
const RESERVE = 200000000n;
const check = (v,m) => { if (!v) throw Error(m); };
const hex = c => c.hash().toString("hex");
const digest = s => typeof s==="string" && HASH.test(s) && !/^0+$/.test(s);
const addr = s => {check(typeof s==="string"&&RAW.test(s),"Noncanonical workchain-0 address");return Address.parseRaw(s);};
function number(s,max=U64) {
 check(typeof s==="string"&&/^(0|[1-9][0-9]{0,77})$/.test(s),"Invalid unsigned integer");
 const n=BigInt(s);check(n<=max,"Integer overflow");return n;
}
const official = Object.freeze({
 username: {collection:"0:80d78a35f955a14b679faa887ff4cd5bfc0f43b4a4eea2a7e6927f3701b273c2",hashes:["a7a2616a4d639a076c2f67e7cce0423fd2a1c2ee550ad651c1eda16ee13bcaca"]},
 number: {collection:"0:0e41dc1dc3c9067ed24248580e12b3359818d83dee0304fabcf80845eafafdb2",hashes:["5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4"]},
 gift: {hashes:["8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32","30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251"]}
});
export function verifyAuctionNftIdentity(nft, policy, expectedOwner) {
 check(nft && Object.hasOwn(official,nft.kind),"Unsupported asset (off-chain excluded)");
 addr(nft.address);addr(nft.collection);addr(expectedOwner);
 check(nft.owner===expectedOwner&&nft.initialized===true,"NFT owner or initialization mismatch");
 const p=official[nft.kind],index=number(nft.index,(1n<<256n)-1n);
 check(nft.itemCode instanceof Cell&&p.hashes.includes(hex(nft.itemCode))&&nft.observedCodeHash===hex(nft.itemCode),"Unapproved NFT item code");
 if(p.collection) check(nft.collection===p.collection,"Nonofficial collection");
 else check(Array.isArray(policy?.giftCollections)&&policy.giftCollections.some(g=>g.collection===nft.collection&&g.codeHash===hex(nft.itemCode)),"Gift collection not in reviewed policy");
 const cfg=beginCell().storeUint(index,256).storeAddress(addr(nft.collection)).endCell();
 const data=beginCell().storeRef(cfg).storeUint(0,1).endCell();
 const derived=contractAddress(0,{code:nft.itemCode,data}).toRawString();
 check(derived===nft.address,"NFT StateInit address mismatch");
 return Object.freeze({kind:nft.kind,nft:derived,owner:expectedOwner,collection:nft.collection,codeHash:hex(nft.itemCode),mayBroadcast:false});
}
function message(op,id) {
 const b=beginCell().storeUint(op,32);
 if(id!==undefined)b.storeUint(id,64);
 return b.endCell();
}
function task(s,kind,id,body,attachmentNano) {
 const key=[s.networkGlobalId,s.auction,s.auctionId,kind,id.toString()].join("/");
 return Object.freeze({key,kind,bidId:id.toString(),auction:s.auction,anchor:s.anchor,bodyBoc:body.toBoc().toString("base64"),bodyHash:hex(body),attachmentNano,maySign:false,mayBroadcast:false});
}
// Requires a coherent, independently authenticated snapshot at one chain anchor.
// policy is operator-pinned configuration, never a request/browser payload.
export function planAuctionActions(s,policy,attempts={},now) {
 check(policy?.networkGlobalId===-3&&s?.networkGlobalId===-3,"Only isolated Testnet candidate");
 addr(s.auction);addr(s.nft);addr(s.seller);
 check(s.auction===policy.auction&&s.nft===policy.nft&&s.seller===policy.seller&&s.auctionId===policy.auctionId&&digest(policy.codeHash)&&s.codeHash===policy.codeHash,"Unpinned auction identity");
 check(digest(s.anchor)&&Number.isSafeInteger(now)&&Number.isSafeInteger(s.chainTime)&&s.chainTime<=now&&now-s.chainTime<=120,"Stale snapshot");
 const auctionId=number(s.auctionId),leading=number(s.leading),end=number(s.endsAt);
 check(auctionId>0n&&Number.isInteger(s.state)&&s.state>=0&&s.state<=10&&typeof s.paused==="boolean"&&typeof s.quarantined==="boolean","Invalid auction state");
 check(Array.isArray(s.bids)&&s.bids.length<=10000,"Invalid bid snapshot");
 const seen=new Set();let locked=0n,leader;
 for(const b of s.bids){
  const id=number(b.id),principal=number(b.principalNano,MAX);
  addr(b.payer);check(id>0n&&id<=leading&&!seen.has(b.id)&&principal>0n&&number(b.reserveNano)===RESERVE&&[0,1,2,3,4].includes(b.status),"Invalid bid record");
  seen.add(b.id);
  if(id===leading)leader=b;
  else check([1,2,3].includes(b.status),"Nonleading bid invalid");
  if([0,1,3].includes(b.status))locked+=principal+RESERVE;
 }
 check(BigInt(seen.size)===leading&&(!leading||leader),"Incomplete bid history");
 check(!leader||[0,4].includes(leader.status),"Invalid leading record");
 check(!leader||((s.state===9||s.state===10)?leader.status===4:leader.status===0),"Inconsistent winner state");
 const expectedLocked=number(s.lockedNano,(1n<<120n)-1n);
 // Settlement bounced legs may add liability beyond bid rows; quarantine only.
 if(s.quarantined||s.state===8||s.state===10||s.bids.some(b=>b.status===3))return {state:"quarantine",tasks:[],mayBroadcast:false};
 check(locked===expectedLocked,"Liability mismatch");
 if([1,2,3,4,5].includes(s.state)) check(s.nftOwner===(s.state===5?leader?.payer:s.auction)||s.state===4,"Unexpected NFT owner");
 const candidates=[];
 for(const b of s.bids)if(b.status===1)candidates.push(task(s,"refund",number(b.id),message(0x41554305,number(b.id)),"100000000"));
 if(!s.paused&&leading>0n&&(s.state===3||(s.state===2&&BigInt(s.chainTime)>=end)))candidates.push(task(s,"finalize",leading,message(0x41554303),"200000000"));
 if(!s.paused&&s.state===5)candidates.push(Object.freeze({key:[-3,s.auction,s.auctionId,"settlement-review",s.leading].join("/"),kind:"settlement-review",bidId:s.leading,auction:s.auction,anchor:s.anchor,maySign:false,mayBroadcast:false}));
 return {state:"observed",tasks:candidates.map(t=>Object.freeze({...t,action:Object.hasOwn(attempts,t.key)?"reconcile":"prepare"})),mayBroadcast:false};
}
export function prepareAuctionSettlementStatement(s,policy,decision,now) {
 // Re-run snapshot validation; this prepares a statement for independent
 // reviewers, not a signature or proof that the NFT transfer actually finalized.
 const plan=planAuctionActions(s,policy,{},now);
 check(plan.tasks.some(t=>t.kind==="settlement-review")&&s.state===5,"Settlement not eligible");
 check(digest(decision?.evidenceHash)&&decision.anchor===s.anchor&&Number.isSafeInteger(decision.expiresAt)&&decision.expiresAt>now&&decision.expiresAt<=now+900,"Invalid evidence binding or expiry");
 const cost=number(decision.costsNano,RESERVE);
 const body=beginCell().storeUint(0x41555331,32).storeInt(-3,32).storeAddress(addr(s.auction)).storeUint(number(s.auctionId),64).storeUint(number(s.leading),64).storeUint(BigInt("0x"+decision.evidenceHash),256).storeCoins(cost).storeUint(decision.expiresAt,64).endCell();
 return Object.freeze({statementBoc:body.toBoc().toString("base64"),statementHash:hex(body),maySign:false,mayBroadcast:false});
}
