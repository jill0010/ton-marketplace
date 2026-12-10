import test from "node:test";
import assert from "node:assert/strict";
import {channelDeliveryReadiness} from "./channel-delivery-readiness.mjs";
test("structural evidence and caller finality flags cannot authorize delivery",()=>{
 const input={expectedOrderId:"x",expectedVault:"v",recipientTelegramId:"123",ownership:"verified",payment:{orderId:"x",vault:"v",structurallyMatched:true,finalized:true}};
 assert.deepEqual(channelDeliveryReadiness(input),{state:"awaiting_independent_finality",mayNotify:false});
 assert.equal(channelDeliveryReadiness({...input,recipientTelegramId:null}).state,"recipient_unverified");
 assert.equal(channelDeliveryReadiness({...input,ownership:"not_owner"}).state,"ownership_unverified");
});
