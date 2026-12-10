import test from "node:test";
import assert from "node:assert/strict";
import {reviewDelivery} from "./channel-testnet-pilot-delivery-review.mjs";
import {makePilotFields,validatePilotFields} from "./channel-testnet-pilot-quorum.mjs";
const t=1796918000;
const row={order_id:"3910f03d-511c-48f5-bfb4-ba430ab3c760",chat_id:"-1002138679921",network_global_id:-3,vault:"0:6a8ce8060aaaab5ca06a260bf90a46fe2ed614b3d546c358445c7a7166beb7de",payment_tx_hash:"8606780251945cfd87f5bc67c9dbfc8c342a7d5022057a818a03d5c64ab08589",payment_evidence_hash:"413085d993e99dc20e67c88dd7e576cdba5d1ac798989840c7cb04dac3e2e28b",username:"freegment1",seller_id:"6259477590",recipient_id:"6372154692",recipient_username:"svipi",payment_state:"funded",state:"delivery_review",observation:"recipient_owner",revision:"12345678-1234-1234-1234-123456789abc",observed_at:new Date(t*1000).toISOString()};
test("only fresh recipient ownership for the exact funded Testnet pilot is eligible",()=>{
 assert.equal(reviewDelivery(row,t).recipientId,"6372154692");
 for(const patch of [{network_global_id:-239},{recipient_id:"1"},{state:"cancel_review"},{observation:"seller_owner"},{observation:"unknown"},{payment_state:"prepared"},{payment_evidence_hash:"0".repeat(64)},{observed_at:new Date((t-121)*1000).toISOString()}])assert.throws(()=>reviewDelivery({...row,...patch},t));
});

test("quorum decision binds exact recipient observation and never authorizes refund or costs",()=>{
 const fields=makePilotFields(row,t);
 assert.equal(fields.outcome,1);assert.equal(fields.costsNano,"0");validatePilotFields(row,fields,t);
 for(const patch of [{outcome:2},{costsNano:"1"},{networkGlobalId:-239},{evidenceHash:"0".repeat(64)},{expiresAt:t+901}])assert.throws(()=>validatePilotFields(row,{...fields,...patch},t));
 assert.throws(()=>validatePilotFields({...row,observation:"seller_owner"},fields,t));
});
