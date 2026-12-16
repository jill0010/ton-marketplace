// Trusted operator fixture adapter, no browser endpoints or payment transition.
import {verifyAdmissionArchive} from "./channel-admission-evidence-archive.mjs";
import {reviewAdmissionFinalityOnce} from "./channel-admission-finality.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const flags={paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false,mayNotifyDelivery:false,refundAuthorized:false};
const deny=()=>Object.freeze({classification:"quarantined",journalRecorded:false,...flags});
// Do not retry uncertain commits; the next explicit review reads the journal.
export async function reviewAndJournalAdmission({attemptId,rpc,reviewArgs}={}){
 if(!uuid.test(attemptId??"")||typeof rpc!=="function")return deny();
 try{
  const before=await rpc("v4_offchain_read_chain_review",{p_attempt:attemptId});
  if(before?.error||!before||before.data!==null&&(!/^[1-9][0-9]*$/.test(before.data?.eventId??"")||!["review_only","quarantined"].includes(before.data.status)))return deny();
  if(before.data?.status==="quarantined")return Object.freeze({classification:"quarantined",journalRecorded:true,...flags});
  if(before.data?.status==="review_only"&&typeof before.data.evidence?.head!=="string")return deny();
  if(before.data?.status==="review_only"){
   try{verifyAdmissionArchive({directory:reviewArgs?.archiveDirectory,archiveHash:before.data.evidence.archiveHash,expected:before.data.evidence})}
   catch{
    const q=await rpc("v4_offchain_append_chain_review",{p_attempt:attemptId,p_previous:before.data.eventId,p_evidence:null,p_reason:"archive"});
    return Object.freeze({classification:"quarantined",journalRecorded:!q?.error&&q?.data?.status==="quarantined",...flags});
   }
  }
  const result=await reviewAdmissionFinalityOnce({...reviewArgs,previousHead:before.data?.evidence?.head});
  const ok=result.classification==="authenticated_historical_review_only";
  const saved=await rpc("v4_offchain_append_chain_review",{p_attempt:attemptId,p_previous:before.data?.eventId??null,p_evidence:ok?result:null,p_reason:ok?null:result.stage});
  if(saved?.error||!saved?.data||saved.data.paymentConfirmed!==false||saved.data.mayMarkPaid!==false||saved.data.mayBroadcast!==false)return deny();
  return Object.freeze({classification:ok&&saved.data.status==="review_only"?"review_only":"quarantined",journalRecorded:true,...flags});
 }catch{return deny()}
}
