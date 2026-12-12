// Manual, isolated, synthetic Testnet only; no automatic executor release.
import {Address,beginCell,Cell} from "@ton/core";
import {lstatSync,existsSync,openSync,writeFileSync,fsyncSync,closeSync} from "node:fs";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {privateFile} from "./nft-auction-executor.mjs";
import {deriveAuctionPilot} from "./nft-auction-pilot.mjs";
import {decodeAuctionStorage} from "./nft-auction-observer.mjs";
import {createAccountReader} from "./nft-auction-deployment.mjs";
import {readFirstRefundReceipt} from "./nft-auction-live-receipts.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const base="/etc/freegment-nft-auction/pilot-draft",journal="/var/lib/freegment-nft-auction/attempts";
function cell(x){const c=Cell.fromBase64(x);check(!c.isExotic,"Unexpected exotic cell");return c}
export function reviewBiddingSnapshot(p,c,a,n){
 check(p.networkGlobalId===-3&&p.fixtureOnly===true&&p.walletMode==="four-wallet-zero-fee"&&p.executionApproved===false&&p.approvalExpiresAt===0&&p.feeBps===0&&c.auction===p.auction&&c.nft===p.nft,"Disabled Testnet draft required");
 check(a.state==="active"&&n.state==="active"&&hash(cell(a.code))===p.codeHash&&hash(cell(n.code))===p.nftCodeHash,"Deployed code mismatch");
 const s=decodeAuctionStorage(cell(a.data)),d=cell(n.data).beginParse(),owner=d.loadAddress().toRawString();d.endParse();
 for(const k of ["auctionId","seller","manager","nft","treasury","networkGlobalId","openingNano","buyNowNano","minStepNano","reserveNano","feeBps","stepBps","duration","extension"])check(s[k]===p[k],"Immutable term mismatch: "+k);
 check(JSON.stringify(s.validators)===JSON.stringify(p.validators),"Validator mismatch");
 check(!s.quarantined&&owner===p.auction&&[1,2].includes(s.state),"Custody not confirmed or unexpected state");
 check(BigInt(a.balanceNano)>=BigInt(s.lockedNano)+250000000n,"Auction overhead insufficient");
 return {...s,nftOwner:owner,auction:p.auction,codeMatched:true,mayBroadcast:false};
}
export function manualBiddingStep(p,s,action,t=Math.floor(Date.now()/1000)){
 check(p.networkGlobalId===-3&&p.fixtureOnly===true&&p.executionApproved===false&&p.feeBps===0&&s.nftOwner===p.auction&&s.auction===p.auction&&!s.quarantined,"Private fixture only");
 const empty=s.state===1&&s.leading==="0"&&s.bids.length===0&&s.lockedNano==="0"&&s.startedAt==="0"&&s.endsAt==="0";
 if(action==="unpause"){
  check(empty&&s.paused,"Auction not awaiting unpause");
  return {action,kind:1,actor:p.manager,amountNano:"50000000",principalNano:"0",bidId:"0"};
 }
 if(action==="bid-a"){
  check(empty&&!s.paused,"Not ready for first bid");
  return {action,kind:2,actor:p.buyerA,amountNano:"700000000",principalNano:"500000000",bidId:"1"};
 }
 if(action==="buy-now"){
  const b=s.bids[0],h=s.bids[1];
  check(s.state===2&&!s.paused&&s.leading==="2"&&s.bids.length===2&&b?.id==="1"&&b.payer===p.buyerA&&b.status===2&&b.principalNano==="500000000"&&b.reserveNano==="200000000"&&h?.id==="2"&&h.payer===p.buyerB&&h.status===0&&h.principalNano==="600000000"&&h.reserveNano==="200000000"&&s.lockedNano==="800000000"&&BigInt(s.endsAt)>BigInt(t+300),"First refund not dispatched or buy-now state differs");
  return {action,kind:4,actor:p.buyerA,amountNano:"1200000000",principalNano:"1000000000",bidId:"3"};
 }
 check(action==="bid-b","Unsupported action");
 const b=s.bids[0];
 check(s.state===2&&!s.paused&&s.leading==="1"&&s.bids.length===1&&b.id==="1"&&b.status===0&&b.payer===p.buyerA&&b.principalNano==="500000000"&&b.reserveNano==="200000000"&&s.lockedNano==="700000000"&&BigInt(s.endsAt)>BigInt(t+300),"First bid not confirmed or deadline too close");
 return {action,kind:3,actor:p.buyerB,amountNano:"800000000",principalNano:"600000000",bidId:"2"};
}
// Server-side transport uses the isolated contract workspace's own @ton/core.
// Browser parity is checked byte-for-byte in CI; no root frontend npm required.
export function pilotBrowserBuyNowRequest(p,now){
 check(p?.networkGlobalId===-3&&p.fixtureOnly===true&&p.executionApproved===false&&p.auctionId==="46723074754526273"&&p.auction==="0:3941a8d963018e25bcc29dc5b0ad161033a5bc27eb7c4ae5d0426df78e9c3ac6"&&p.buyerA==="0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d"&&Number.isSafeInteger(now)&&now>0,"Browser fixture mismatch");
 const body=beginCell().storeUint(0x41554302,32).storeUint(3n,64).storeCoins(1000000000n).storeBit(true).endCell();
 return {network:"-3",from:p.buyerA,validUntil:now+180,messages:[{address:Address.parseRaw(p.auction).toString({testOnly:true,bounceable:true}),amount:"1200000000",payload:body.toBoc().toString("base64")}]};
}
async function main(){
 check(process.getuid()===0&&process.cwd()==="/opt/freegment-nft-auction/contracts/marketplace","Isolated root operator required");
 const p=JSON.parse(privateFile(join(base,"policy.json"),1048576));
 const c=deriveAuctionPilot(p,Cell.fromBoc(privateFile(join(base,"auction-code.boc"),1048576))[0],Cell.fromBoc(privateFile(join(base,"fixture-code.boc"),1048576))[0]);
 const [requested,approval,...extra]=process.argv.slice(2),browser=requested==="browser-buy-now",action=browser?"buy-now":requested;
 check(extra.length===0&&["inspect","unpause","bid-a","bid-b","buy-now"].includes(action),"Unsupported action");
 check(action==="inspect"?approval===undefined:approval==="--approve-testnet-"+requested+"-"+p.auctionId,"Exact manual approval required");
 const account=createAccountReader({includeCells:true}),a=await account(p.auction),n=await account(p.nft),s=reviewBiddingSnapshot(p,c,a,n);
 console.log(JSON.stringify({auction:p.auction,nft:p.nft,state:s.state,paused:s.paused,nftOwner:s.nftOwner,codeMatched:true,leading:s.leading,startedAt:s.startedAt,endsAt:s.endsAt,lockedNano:s.lockedNano,bids:s.bids,mayBroadcast:false},null,2));
 if(action==="inspect")return;
 if(action==="buy-now")readFirstRefundReceipt(p);
 const step=manualBiddingStep(p,s,action),lock=join(journal,"manual-"+p.auctionId+"-"+action+".json"),st=lstatSync(journal);
 check(st.isDirectory()&&st.uid===0&&(st.mode&0o077)===0&&!existsSync(lock),"Previous attempt; reconcile only");
 const w=await account(step.actor);check(w.state==="active"&&BigInt(w.balanceNano)>BigInt(step.amountNano)+50000000n,"Testnet wallet not ready");
 let request;if(browser)request=pilotBrowserBuyNowRequest(p,Math.floor(Date.now()/1000));
 const f=openSync(lock,"wx",0o600);
 try{writeFileSync(f,JSON.stringify({networkGlobalId:-3,auctionId:p.auctionId,auction:p.auction,...step,submittedOrUnknown:true,mayRetry:false}));fsyncSync(f)}finally{closeSync(f)}
 const dir=openSync(journal,"r");try{fsyncSync(dir)}finally{closeSync(dir)}
 if(browser){console.log(JSON.stringify({networkGlobalId:-3,auctionId:p.auctionId,action:"buy-now",request,submittedOrUnknown:true,mayRetry:false,mayBroadcast:false}));return;}
 const env={PATH:"/opt/ton-node24/bin:/usr/local/bin:/usr/bin:/bin",HOME:process.env.HOME??"/root",TERM:process.env.TERM??"xterm",LANG:"C.UTF-8",AUCTION_MANUAL_APPROVED:"true",AUCTION_MANUAL_NETWORK:"-3",AUCTION_MANUAL_KIND:String(step.kind),AUCTION_MANUAL_ACTOR:step.actor,AUCTION_MANUAL_AUCTION:p.auction,AUCTION_MANUAL_NFT:p.nft,AUCTION_MANUAL_SELLER:p.seller,AUCTION_MANUAL_MANAGER:p.manager,AUCTION_MANUAL_BUYER_A:p.buyerA,AUCTION_MANUAL_BUYER_B:p.buyerB,AUCTION_MANUAL_ID:p.auctionId};
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 const r=spawnSync("/usr/local/bin/acton",["script","scripts/nft-auction-manual-bid.tolk","--net","testnet","--tonconnect"],{env,stdio:"inherit",timeout:600000});
 check(!r.error&&r.status===0,"Manual attempt uncertain; reconcile only");
 console.log(JSON.stringify({action,submittedOrUnknown:true,mayRetry:false,mayBroadcast:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
