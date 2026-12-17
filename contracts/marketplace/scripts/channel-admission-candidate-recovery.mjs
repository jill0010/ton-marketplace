// Internal fixture-only recovery and notification simulation. No transport.
import {verifyAdmissionArchive} from "./channel-admission-evidence-archive.mjs";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const event=x=>typeof x==="string"&&/^[1-9][0-9]{0,18}$/.test(x)&&BigInt(x)<=9223372036854775807n;
const flags={fixtureOnly:true,paymentConfirmed:false,realOrderCreated:false,mayNotifyDelivery:false,mayBroadcast:false,refundAuthorized:false,maySend:false};
const deny=()=>Object.freeze({state:"blocked",...flags});
const safeOrder=(d,a)=>d?.attemptId===a&&uuid(d.candidateId)&&event(d.eventId)&&event(d.chainEventId)&&d.networkGlobalId===-3&&["awaiting_delivery_simulation","delivery_review","cancel_review","disputed","quarantined","evidence_refresh_required"].includes(d.state)&&d.fixtureOnly===true&&d.paymentConfirmed===false&&d.realOrderCreated===false&&d.mayMarkPaid===false&&d.mayNotifyDelivery===false&&d.mayBroadcast===false&&d.refundAuthorized===false;
const safeNotice=(d,c)=>d?.candidateId===c&&uuid(d.noticeId)&&event(d.eventId)&&["delivery_review","cancel_review","disputed"].includes(d.kind)&&["pending_simulation","simulated","blocked","simulation_unknown"].includes(d.outcome)&&d.fixtureOnly===true&&d.maySend===false&&d.mayNotifyDelivery===false&&d.realOrderCreated===false&&d.paymentConfirmed===false;
async function call(rpc,name,args){const r=await rpc(name,args);if(!r||r.error)throw Error("Recovery unavailable");return r.data}
export async function recoverCandidateOnce({attemptId,rpc,archiveDirectory,prepareNotice=false}={}){
 if(!uuid(attemptId)||typeof rpc!=="function")return deny();
 try{
  const o=await call(rpc,"v4_offchain_recover_order_candidate",{p_attempt:attemptId});
  if(o===null)return Object.freeze({state:"not_found",...flags});
  if(!safeOrder(o,attemptId))return deny();
  const c=await call(rpc,"v4_offchain_read_chain_review",{p_attempt:attemptId});
  if(!event(c?.eventId)||c.eventId!==o.chainEventId||!["review_only","quarantined"].includes(c.status)||c.paymentConfirmed!==false||c.mayMarkPaid!==false||c.mayBroadcast!==false)return deny();
  let failed=false;
  if(c.status==="review_only"){try{verifyAdmissionArchive({directory:archiveDirectory,archiveHash:c.evidence?.archiveHash,expected:c.evidence})}catch{failed=true}}
  const r=await call(rpc,"v4_offchain_reconcile_order_candidate",{p_attempt:attemptId,p_chain_event:c.eventId,p_archive_failed:failed});
  if(!safeOrder(r,attemptId)||r.candidateId!==o.candidateId)return deny();
  let notice=null;
  if(prepareNotice===true&&!failed&&c.status==="review_only"&&["delivery_review","cancel_review","disputed"].includes(r.state)&&r.chainEventId===c.eventId){
   const n=await call(rpc,"v4_offchain_prepare_candidate_notice",{p_candidate:r.candidateId,p_event:r.eventId,p_chain_event:r.chainEventId,p_archive:c.evidence.archiveHash});
   if(n!==null){if(!safeNotice(n,r.candidateId)||n.eventId!==r.eventId)return deny();notice={noticeId:n.noticeId,kind:n.kind,outcome:n.outcome}}
  }
  return Object.freeze({candidateId:r.candidateId,attemptId,eventId:r.eventId,chainEventId:r.chainEventId,state:r.state,notice,...flags});
 }catch{return deny()}
}
// A simulation completion is an explicit local result, not Telegram delivery.
// No automatic retry after ambiguous commit.
export async function recordNoticeSimulationOnce({noticeId,candidateId,requestId,outcome,rpc}={}){
 if(!uuid(noticeId)||!uuid(candidateId)||!uuid(requestId)||!["simulated","simulation_unknown"].includes(outcome)||typeof rpc!=="function")return deny();
 try{
  const n=await call(rpc,"v4_offchain_read_candidate_notice",{p_notice:noticeId});
  if(!safeNotice(n,candidateId)||n.noticeId!==noticeId)return deny();
  const r=await call(rpc,"v4_offchain_record_candidate_notice_simulation",{p_notice:noticeId,p_request:requestId,p_outcome:outcome});
  if(!safeNotice(r,candidateId)||r.noticeId!==noticeId)return deny();
  return Object.freeze({noticeId,candidateId,outcome:r.outcome,...flags});
 }catch{return deny()}
}
