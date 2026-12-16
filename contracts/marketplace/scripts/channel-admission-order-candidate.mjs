// Isolated projection, not a real order or a payment admission endpoint.
import {verifyDeliveryObservationPair} from "./channel-admission-delivery-evidence.mjs";
import {verifyAdmissionArchive} from "./channel-admission-evidence-archive.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const eid=x=>typeof x==="string"&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const flags=Object.freeze({fixtureOnly:true,networkGlobalId:-3,paymentConfirmed:false,realOrderCreated:false,mayMarkPaid:false,mayBroadcast:false,mayNotifyDelivery:false,refundAuthorized:false});
const blocked=()=>Object.freeze({state:"blocked",candidateRecorded:false,...flags});
const states=new Set(["awaiting_delivery_simulation","delivery_review","cancel_review","disputed","quarantined","evidence_refresh_required"]);

async function readChain(rpc,attemptId,archiveDirectory){
 const r=await rpc("v4_offchain_read_chain_review",{p_attempt:attemptId}),d=r?.data,e=d?.evidence;
 if(r?.error||d?.status!=="review_only"||!eid(d.eventId)||d.paymentConfirmed!==false||d.mayMarkPaid!==false||d.mayBroadcast!==false||
 e?.networkGlobalId!==-3||e.classification!=="authenticated_historical_review_only"||e.historicalPaymentAuthenticated!==true||e.latestAdmissionStateVerified!==true||e.reviewDepthSatisfied!==true||e.independentLiveSignerEvidenceVerified!==false||!hex(e.archiveHash))throw Error("Invalid chain review");
 verifyAdmissionArchive({directory:archiveDirectory,archiveHash:e.archiveHash,expected:e});
 return {eventId:d.eventId,archiveHash:e.archiveHash};
}
function result(r,attemptId,candidateId){
 const d=r?.data;
 if(r?.error||!uuid(d?.candidateId)||d.attemptId!==attemptId||candidateId!==undefined&&d.candidateId!==candidateId||!eid(d.eventId)||!eid(d.chainEventId)||!states.has(d.state)||Object.keys(flags).some(k=>d[k]!==flags[k]))return blocked();
 return Object.freeze({candidateId:d.candidateId,attemptId,eventId:d.eventId,chainEventId:d.chainEventId,state:d.state,candidateRecorded:true,...flags});
}
export async function createIsolatedAdmissionOrder({attemptId,archiveDirectory,rpc}={}){
 if(!uuid(attemptId)||typeof rpc!=="function")return blocked();
 try{
  const c=await readChain(rpc,attemptId,archiveDirectory);
  return result(await rpc("v4_offchain_create_order_candidate",{p_attempt:attemptId,p_chain_event:c.eventId,p_archive:c.archiveHash}),attemptId);
 }catch{return blocked()}
}
// Legacy single-hash simulation is deliberately disabled.
export async function simulateAdmissionDelivery(){return blocked()}
export async function reviewIsolatedAdmissionDelivery({attemptId,candidateId,previousEventId,requestId,action,config,pin,packets,buyerSession,archiveDirectory,rpc}={}){
 if(!uuid(attemptId)||!uuid(candidateId)||!uuid(requestId)||!eid(previousEventId)||!["observe_ownership","request_cancel"].includes(action)||typeof rpc!=="function")return blocked();
 try{
  const before=await rpc("v4_offchain_read_order_candidate",{p_candidate:candidateId}),checked=result(before,attemptId,candidateId);
  if(!checked.candidateRecorded)return blocked();
  if(checked.state==="quarantined")return checked;
  if(checked.eventId!==previousEventId)return blocked();
  const c=await readChain(rpc,attemptId,archiveDirectory);
  if(pin?.candidateId!==candidateId||pin.attemptId!==attemptId||pin.previousEventId!==previousEventId||pin.chainEventId!==c.eventId||pin.archiveHash!==c.archiveHash)return blocked();
  const e=verifyDeliveryObservationPair({config,pin,packets});
  if(action==="request_cancel"&&(!uuid(buyerSession?.actor)||!uuid(buyerSession?.session)||!/^\d{1,16}$/.test(buyerSession?.buyerId??"")||typeof buyerSession.verifiedAt!=="string"))return blocked();
  if(action==="observe_ownership"&&buyerSession!==undefined)return blocked();
  return result(await rpc("v4_offchain_review_candidate_delivery",{p_candidate:candidateId,p_previous:previousEventId,p_chain_event:c.eventId,p_archive:c.archiveHash,p_request:requestId,p_action:action,p_evidence:e,p_actor:buyerSession?.actor??null,p_session:buyerSession?.session??null,p_buyer_id:buyerSession?.buyerId??null,p_verified_at:buyerSession?.verifiedAt??null}),attemptId,candidateId);
 }catch{return blocked()}
}
