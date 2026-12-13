// Consume the existing authenticated live snapshot; never authorize execution.
// Optional write to the separate private testnet table only.
import {pathToFileURL} from "node:url";
import {privateFile,local} from "./nft-auction-executor.mjs";
import {withLiveAuctionProof} from "./nft-auction-live.mjs";
import {syncPilotProjection} from "./nft-auction-pilot.mjs";
export async function syncObservedAuction(p,env=process.env,observe=withLiveAuctionProof,fetcher=fetch){
 if(p?.networkGlobalId!==-3||p.fixtureOnly!==true||p.executionApproved!==false||p.approvalExpiresAt!==0)throw Error("Disabled synthetic Testnet policy required");
 return observe(p,local,async(_proof,r)=>{
  if(r.mayBroadcast!==false||!r.snapshot)throw Error("Invalid observation");
  const result=await syncPilotProjection(p,r.snapshot,env,fetcher);
  return {enabled:result.enabled,applied:result.applied??false,auctionId:result.row.auction_id,state:result.row.state,bids:result.row.bids.length,observedAt:result.row.observed_at,publicVisible:false,maySign:false,mayBroadcast:false};
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,...extra]=process.argv.slice(2);if(extra.length)throw Error("Only policy file accepted");
 const p=JSON.parse(privateFile(file,1048576));
 console.log(JSON.stringify(await syncObservedAuction(p)));
}
