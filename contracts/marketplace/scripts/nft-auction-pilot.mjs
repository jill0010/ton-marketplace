// Isolated synthetic NFT Testnet pilot. Produces unsigned TON Connect requests,
// never sends a transaction. No production NFT or wallet key handling.
import {Address,Cell,Dictionary,beginCell,contractAddress,storeStateInit} from "@ton/core";
import {pathToFileURL} from "node:url";
import {privateFile,local,validateAuctionExecution,bindExecutionSnapshot} from "./nft-auction-executor.mjs";
import {withLiveAuctionProof} from "./nft-auction-live.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const raw=/^0:[0-9a-f]{64}$/;
const addr=s=>{check(typeof s==="string"&&raw.test(s),"Canonical wallet required");return Address.parseRaw(s)};
const num=(x,max)=>{check(typeof x==="string"&&/^(0|[1-9][0-9]{0,19})$/.test(x),"Invalid amount");const n=BigInt(x);check(n<=max,"Amount too large");return n};
const boc=c=>c.toBoc().toString("base64");
export function deriveAuctionPilot(p,auctionCode,nftCode){
 check(p?.networkGlobalId===-3&&p.feeBps===0&&p.reserveNano==="200000000"&&p.costsNano==="0"&&p.maxPrincipalNano==="1000000000"&&/^[1-9][0-9]{0,18}$/.test(p.auctionId??"")&&BigInt(p.auctionId)<9223372036854775807n,"Private fixture terms required");
 check(Array.isArray(p.validators)&&p.validators.length===3&&new Set(p.validators).size===3&&p.validators.every(k=>typeof k==="string"&&/^[a-f0-9]{64}$/.test(k)&&!/^0+$/.test(k)),"Distinct reviewed public keys required");
 check(p.fixtureOnly===true&&p.kind==="test_fixture"&&p.duration===604800&&p.extension===3600&&p.stepBps===500&&p.minStepNano==="10000000","Fixed Testnet pilot terms required");
 check(hash(auctionCode)===p.codeHash&&hash(nftCode)===p.nftCodeHash&&p.mockNftCodeHash===p.nftCodeHash,"Reviewed build hash mismatch");
 const seller=addr(p.seller),manager=addr(p.manager),treasury=addr(p.treasury);
 for(const a of [p.sponsor,p.buyerA,p.buyerB])addr(a);
 if(p.walletMode==="four-wallet-zero-fee"){
  check(p.manager===p.treasury&&p.manager===p.sponsor&&new Set([p.seller,p.manager,p.buyerA,p.buyerB]).size===4,"Four-wallet fixture roles mismatch");
 }else check(p.walletMode===undefined&&new Set([p.seller,p.manager,p.treasury,p.sponsor,p.buyerA,p.buyerB]).size===6,"Distinct pilot roles required");
 const opening=num(p.openingNano,BigInt(p.maxPrincipalNano)),buyNow=num(p.buyNowNano,BigInt(p.maxPrincipalNano));
 check(opening>0n&&buyNow>opening,"Pilot buy-now must exceed opening");
 const nftInit={code:nftCode,data:beginCell().storeAddress(seller).endCell()},nft=contractAddress(0,nftInit);
 const parties=beginCell().storeAddress(seller).storeAddress(nft).storeAddress(manager).endCell();
 const terms=beginCell().storeUint(BigInt(p.auctionId),64).storeCoins(opening).storeCoins(buyNow).storeCoins(BigInt(p.minStepNano)).storeCoins(200000000n).storeUint(500,16).storeUint(0,16).storeUint(604800,32).storeUint(3600,32).endCell();
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));p.validators.forEach((k,i)=>keys.set(i,BigInt("0x"+k)));
 const cfg=beginCell().storeAddress(treasury).storeInt(-3,32).storeDict(keys).endCell();
 const progress=beginCell().storeUint(0,256).storeCoins(0).storeCoins(0).storeCoins(0).storeUint(0,8).endCell();
 const settlement=beginCell().storeRef(cfg).storeRef(progress).endCell();
 const data=beginCell().storeRef(parties).storeRef(terms).storeBit(0).storeRef(settlement).storeUint(0,8).storeBit(true).storeBit(false).storeUint(0,64).storeUint(0,64).storeUint(0,64).storeCoins(0).endCell();
 const auctionInit={code:auctionCode,data},auction=contractAddress(0,auctionInit);
 return {nftInit,auctionInit,nft:nft.toRawString(),auction:auction.toRawString(),dataHash:hash(data)};
}
export function buildAuctionPilot(p,auctionCode,nftCode,t=Math.floor(Date.now()/1000)){
 validateAuctionExecution(p,t);
 const c=deriveAuctionPilot(p,auctionCode,nftCode);
 check(c.nft===p.nft&&c.auction===p.auction,"StateInit address differs from approval");
 return c;
}
function request(from,to,amount,payload,t,init){
 return {network:"-3",from,validUntil:t+90,messages:[{address:addr(to).toString({testOnly:true,bounceable:!init}),amount:String(amount),...(payload?{payload:boc(payload)}:{}),...(init?{stateInit:boc(beginCell().store(storeStateInit(init)).endCell())}:{})}]};
}
export function pilotDeploymentRequests(p,c,t=Math.floor(Date.now()/1000)){
 validateAuctionExecution(p,t);check(p.fixtureOnly===true&&c.auction===p.auction&&c.nft===p.nft,"Wrong fixture");
 return {networkGlobalId:-3,fixtureOnly:true,nft:request(p.seller,p.nft,100000000n,null,t,c.nftInit),auction:request(p.manager,p.auction,1000000000n,null,t,c.auctionInit),mayBroadcast:false};
}
export function pilotWalletRequest(p,s,action,from,amount,t=Math.floor(Date.now()/1000)){
 bindExecutionSnapshot(p,s,t);check(p.fixtureOnly===true&&p.kind==="test_fixture"&&raw.test(from)&&s.nftOwner,"Authenticated fixture ownership required");
 check(t+90<=p.approvalExpiresAt,"Approval expires too soon");
 let to=p.auction,body,value;
 if(action==="custody"){
  check(from===p.seller&&s.state===0&&s.paused&&s.nftOwner===p.seller&&s.leading==="0","Fixture not eligible for custody");
  to=p.nft;value=100000000n;
  body=beginCell().storeUint(0x5fcc3d14,32).storeUint(BigInt(p.auctionId),64).storeAddress(addr(p.auction)).storeAddress(addr(p.seller)).storeBit(false).storeCoins(10000000n).storeBit(false).endCell();
 }else if(action==="unpause"){
  check(from===p.manager&&s.state===1&&s.paused&&s.nftOwner===p.auction,"Custody not verified");value=50000000n;body=beginCell().storeUint(0x41554301,32).storeBit(false).endCell();
 }else if(action==="cancel"){
  check(from===p.seller&&s.state===1&&s.leading==="0"&&s.nftOwner===p.auction,"Seller cancellation unavailable");value=200000000n;body=beginCell().storeUint(0x41554304,32).endCell();
 }else{
  check(["bid","buy-now"].includes(action)&&!s.paused&&[1,2].includes(s.state)&&s.nftOwner===p.auction&&[p.buyerA,p.buyerB].includes(from)&&from!==p.seller&&from!==p.manager&&from!==p.sponsor&&s.bids.length<20,"Unapproved bidder or auction");
  check(s.state===1||BigInt(s.endsAt)>BigInt(t+90),"Auction deadline too close");
  const principal=num(amount,BigInt(p.maxPrincipalNano)),high=s.bids.find(b=>b.id===s.leading),relative=high?(BigInt(high.principalNano)*BigInt(s.stepBps)+9999n)/10000n:0n,step=relative>BigInt(s.minStepNano)?relative:BigInt(s.minStepNano);
  const minimum=high?BigInt(high.principalNano)+step:BigInt(s.openingNano),buy=BigInt(s.buyNowNano);
  check(principal>0n&&(action==="buy-now"?buy>0n&&principal===buy:principal>=minimum&&(!buy||principal<buy)),"Invalid bid amount");
  value=principal+200000000n;body=beginCell().storeUint(0x41554302,32).storeUint(BigInt(s.leading)+1n,64).storeCoins(principal).storeBit(action==="buy-now").endCell();
 }
 return {networkGlobalId:-3,fixtureOnly:true,auction:p.auction,nft:p.nft,action,anchor:s.anchor,request:request(from,to,value,body,t),mayBroadcast:false};
}
export function pilotProjection(p,s){
 check(p.fixtureOnly===true&&p.networkGlobalId===-3&&s.networkGlobalId===-3&&s.auction===p.auction&&s.nft===p.nft&&s.auctionId===p.auctionId&&s.codeHash===p.codeHash,"Wrong projection");
 const states=["awaiting_custody","waiting_bid","active","ended","delivering","settlement_pending","returning","return_observed","quarantined","settlement_dispatched","quarantined"];
 const state=s.quarantined?"quarantined":states[s.state];check(state,"Invalid state");
 return {network_global_id:-3,auction_address:s.auction,nft_address:s.nft,auction_id:s.auctionId,observed_at:s.chainTime,anchor:s.anchor,state,paused:s.paused,leading:s.leading,ends_at:s.endsAt,locked_nano:s.lockedNano,nft_owner:s.nftOwner??null,bids:s.bids.map(b=>({...b,state:b.status===0?(s.state>=3?"winner_pending":"leading"):b.status===1?"refund_pending":b.status===2?"refund_dispatched":b.status===3?"quarantined":"settlement_dispatched"})),public_visible:false};
}
export async function syncPilotProjection(p,s,env=process.env,fetcher=fetch){
 const row=pilotProjection(p,s);
 if(env.V4_AUCTION_TESTNET_PROJECTION_ENABLED!=="true")return {enabled:false,row};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 check(/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")&&key,"Private projection configuration missing");
 const r=await fetcher(url+"/rest/v1/rpc/v4_auction_sync_testnet_pilot",{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({p_row:row}),signal:AbortSignal.timeout(15000)});
 check(r.ok,"Projection sync failed");return {enabled:true,applied:await r.json(),row};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [policyFile,action,from,amount]=process.argv.slice(2),p=JSON.parse(privateFile(policyFile,1048576).toString("utf8"));
 validateAuctionExecution(p);
 if(action==="prepare-deploy"){
  const c=buildAuctionPilot(p,Cell.fromBoc(privateFile(from,1048576))[0],Cell.fromBoc(privateFile(amount,1048576))[0]);
  console.log(JSON.stringify(pilotDeploymentRequests(p,c)));
 }else await withLiveAuctionProof(p,local,async (_proof,r)=>{
  console.log(JSON.stringify(action==="sync"?await syncPilotProjection(p,r.snapshot):pilotWalletRequest(p,r.snapshot,action,from,amount)));
 });
}
