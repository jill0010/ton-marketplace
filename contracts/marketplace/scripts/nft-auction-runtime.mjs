// Single read-only pilot cycle: one authenticated snapshot, candidate journal,
// optional private database sync and review. No wallet transport or signer.
import {pathToFileURL} from "node:url";
import {privateFile,local} from "./nft-auction-executor.mjs";
import {withLiveAuctionProof} from "./nft-auction-live.mjs";
import {persistAuctionCandidate} from "./nft-auction-observer.mjs";
import {syncPilotProjection} from "./nft-auction-pilot.mjs";
import {runPilotReview} from "./nft-auction-review.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
export async function runPilotCycle(p,env=process.env,{observe=withLiveAuctionProof,persist=persistAuctionCandidate,sync=syncPilotProjection,review=runPilotReview}={}){
 check(p?.networkGlobalId===-3&&p.fixtureOnly===true&&p.executionApproved===false&&p.approvalExpiresAt===0,"Disabled synthetic Testnet policy required");
 check(env.V4_AUCTION_PILOT_REVIEW_ENABLED!=="true"||env.V4_AUCTION_TESTNET_PROJECTION_ENABLED==="true","Review requires private projection");
 if(env.V4_AUCTION_TESTNET_PROJECTION_ENABLED==="true")check(/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(env.SUPABASE_URL??"")&&env.SUPABASE_URL===env.V4_AUCTION_ISOLATED_SUPABASE_URL&&env.SUPABASE_URL!=="https://qmvvlkierfiogituccbo.supabase.co","Explicit non-production Supabase project required");
 return observe(p,{...local,chronologicalReadOnly:true},async(proof,r)=>{
  check(r.mayBroadcast===false&&r.plan?.mayBroadcast===false&&r.snapshot?.networkGlobalId===-3,"Invalid observation");
  if(!Number.isSafeInteger(r.snapshot.chainTime)||Math.floor(Date.now()/1000)-r.snapshot.chainTime>120||r.snapshot.chainTime>Math.floor(Date.now()/1000))throw Error("Observation expired before business update");
  let created=0;
  for(const task of r.plan.tasks){check(task.mayBroadcast===false,"Unexpected task authority");if(persist("/var/lib/freegment-nft-auction/candidates",task))created++}
  const s=await sync(p,r.snapshot,env);
  const q=await review(p,env,async(_p,_l,consume)=>consume(proof,r));
  return {auctionId:p.auctionId,state:s.row.state,observedAt:s.row.observed_at,bids:s.row.bids.length,candidates:r.plan.tasks.length,created,projectionEnabled:s.enabled,projectionApplied:s.applied??false,reviewEnabled:q.enabled,reviewStatus:q.status??null,publicVisible:false,maySign:false,mayBroadcast:false};
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,...extra]=process.argv.slice(2);check(file==="/etc/freegment-nft-auction/pilot-draft/policy.json"&&extra.length===0,"Only existing disabled pilot accepted");
 try{const p=JSON.parse(privateFile(file,1048576));console.log(JSON.stringify(await runPilotCycle(p)))}catch(e){console.error("Auction pilot cycle failed; no signing or transaction performed: "+(e instanceof Error?e.message.slice(0,400):"unknown error"));process.exitCode=1}
}
