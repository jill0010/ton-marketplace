import test from "node:test";
import assert from "node:assert/strict";
import {classifyAdmissionInboundForReview as review} from "./channel-admission-inbound-review.mjs";
const gate="0:"+"a".repeat(64),payer="0:"+"b".repeat(64);
const m={messageHash:"1".repeat(64),transactionHash:"2".repeat(64),sender:payer,destination:gate,amountNano:"20200000000"};
const base={networkGlobalId:-3,admission:gate,inbound:m};
function check(records,expected,override={}){
 const r=review({...base,records,...override});
 assert.deepEqual(r,{classification:expected,refundAuthorized:false,mayBroadcast:false});
}
test("exact known receipt classes are review-only",()=>{
 for(const kind of ["accepted","rejected","operational","returned"])check([{...m,kind}],"matched_"+kind);
});
test("unrecognized transfer and another same amount payer transfer stay quarantined",()=>{
 check([],"unclassified_manual_review");
 check([{...m,messageHash:"3".repeat(64),transactionHash:"4".repeat(64),kind:"accepted"}],"unclassified_manual_review");
});
test("conflicting evidence, duplicate records and partial hash matches fail closed",()=>{
 check([{...m,kind:"accepted"},{...m,kind:"rejected"}],"conflicting_records");
 check([{...m,amountNano:"20200000001",kind:"accepted"}],"conflicting_records");
 check([{...m,transactionHash:"4".repeat(64),kind:"rejected"}],"conflicting_records");
 check([{...m,messageHash:"4".repeat(64),kind:"rejected"}],"conflicting_records");
});
test("mainnet, wrong account, malformed evidence and unknown type are not review candidates",()=>{
 check([],"invalid_review_input",{networkGlobalId:-239});
 check([],"invalid_review_input",{inbound:{...m,destination:payer}});
 check([],"invalid_review_input",{inbound:{...m,amountNano:20200000000}});
 check([{...m,kind:"refund"}],"invalid_review_input");
});
