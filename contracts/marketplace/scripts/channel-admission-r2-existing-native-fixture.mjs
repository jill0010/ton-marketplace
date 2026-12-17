import {createHash} from "node:crypto";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {ORDER1_ARCHIVES,readVendoredOrder1Artifact,verifyArchivedOrder1Files} from "./s08-f03-order1-fetch-evidence.mjs";
import {r2ProofFlags} from "./channel-admission-r2-native-links.mjs";
// Distinct earlier refund fixture, NOT a ChannelAdmission payment.
export function replayExistingTestnetRefundFixture({root}={}){
 let d;
 try{
  d=mkdtempSync(join(tmpdir(),"r2-native-refund-"));
  const files={};
  for(const pin of ORDER1_ARCHIVES){const bytes=readVendoredOrder1Artifact(pin,root===undefined?{}:{root});if(!bytes)throw Error("missing fixture");const p=join(d,pin.file);writeFileSync(p,bytes,{flag:"wx",mode:0o600});files[pin.file]=p}
  const stateHash=verifyArchivedOrder1Files(files);
  return Object.freeze({classification:"existing_testnet_refund_components_review_only",source:"s08-f03-order1",historicalRefundComponentMatched:true,postStateHash:stateHash.toString("hex"),archiveDigest:createHash("sha256").update(JSON.stringify(ORDER1_ARCHIVES)).digest("hex"),channelAdmissionPaymentMatched:false,rawCheckpointProofPresent:false,...r2ProofFlags});
 }catch{return Object.freeze({classification:"quarantined",channelAdmissionPaymentMatched:false,rawCheckpointProofPresent:false,...r2ProofFlags})}
 finally{if(d)rmSync(d,{recursive:true,force:true})}
}
