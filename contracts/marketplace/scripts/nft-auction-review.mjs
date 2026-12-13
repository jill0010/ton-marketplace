// One read-only review of the pinned synthetic pilot. Never signs, submits,
// rewrites an attempt journal or promotes a listing to the public catalog.
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {privateFile,local} from "./nft-auction-executor.mjs";
import {withLiveAuctionProof} from "./nft-auction-live.mjs";
import {pilotProjection} from "./nft-auction-pilot.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function pilotReviewReport(p,r,admitted,t=Math.floor(Date.now()/1000)){
 check(p.networkGlobalId===-3&&p.fixtureOnly===true&&p.executionApproved===false&&p.approvalExpiresAt===0&&r.mayBroadcast===false,"Disabled Testnet review only");
 const s=r.snapshot,row=pilotProjection(p,s);
 check(hex(s.anchor)&&Number.isSafeInteger(s.chainTime)&&s.chainTime<=t&&t-s.chainTime<=120&&s.bids.length<=20&&Array.isArray(r.plan?.tasks),"Invalid review snapshot");
 const tasks=r.plan.tasks.map(x=>{
  check(["refund","finalize","settlement-review"].includes(x.kind)&&x.auction===p.auction&&x.anchor===s.anchor&&x.key===[-3,p.auction,p.auctionId,x.kind,x.bidId].join("/"),"Invalid review task");
  return {kind:x.kind,bidId:x.bidId,action:admitted(x.key)?"reconcile_existing_attempt":"candidate_only"};
 });
 const status=row.state==="quarantined"||tasks.some(x=>x.action==="reconcile_existing_attempt")||[4,6,8,9,10].includes(s.state)||s.bids.some(b=>[2,3,4].includes(b.status))?"needs_review":"observed";
 return {status,report:{auction:p.auction,auctionId:p.auctionId,anchor:s.anchor,observedAt:s.chainTime,state:row.state,nftOwner:row.nft_owner,lockedNano:row.locked_nano,bids:row.bids,tasks,maySign:false,mayBroadcast:false,publicVisible:false}};
}
export async function runPilotReview(p,env=process.env,observe=withLiveAuctionProof,fetcher=fetch,admitted=k=>existsSync(join("/var/lib/freegment-nft-auction/attempts",digest(k)+".json"))){
 check(p?.networkGlobalId===-3&&p.fixtureOnly===true&&p.executionApproved===false&&p.approvalExpiresAt===0,"Disabled Testnet policy required");
 if(env.V4_AUCTION_PILOT_REVIEW_ENABLED!=="true")return {enabled:false,maySign:false,mayBroadcast:false};
 const url=env.SUPABASE_URL,key=env.SUPABASE_SERVICE_ROLE_KEY;
 check(/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url??"")&&key,"Private review configuration required");
 const rpc=async(name,body)=>{
  const r=await fetcher(url+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  check(r.ok,"Review RPC unavailable");return r.json();
 };
 const claim=await rpc("v4_auction_claim_pilot_review",{p_address:p.auction});
 if(!claim)return {enabled:true,claimed:false,maySign:false,mayBroadcast:false};
 check(claim.auction_address===p.auction&&typeof claim.id==="string"&&typeof claim.lease==="string","Review claim mismatch");
 let result;
 try{result=await observe(p,local,(_proof,r)=>pilotReviewReport(p,r,admitted))}
 catch{result={status:"failed",report:{auction:p.auction,reason:"observation_unavailable",maySign:false,mayBroadcast:false}}}
 check(await rpc("v4_auction_finish_pilot_review",{p_id:claim.id,p_lease:claim.lease,p_status:result.status,p_report:result.report})===true,"Review result not committed");
 return {enabled:true,claimed:true,status:result.status,maySign:false,mayBroadcast:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,...extra]=process.argv.slice(2);check(extra.length===0,"Only private policy path allowed");
 const p=JSON.parse(privateFile(file,1048576));
 try{console.log(JSON.stringify(await runPilotReview(p)))}catch{console.error("Pilot review unavailable");process.exitCode=1}
}
