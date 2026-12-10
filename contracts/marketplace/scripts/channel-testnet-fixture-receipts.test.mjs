import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,storeMessageRelaxed,internal} from "@ton/core";
import {inspectPayoutMessage} from "./channel-testnet-fixture-receipts.mjs";
// Encode complete source-bearing internal Message using storeMessage rather
// than relaxed source-none messages, so the exact payout checks are exercised.
import {storeMessage} from "@ton/core";
const vault=Address.parseRaw("0:1a9a05edf72cff648fc0ff863d5bed7823d6c9bd1a476ebe1c851e35c7044ef2");
const seller=Address.parse("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
function payout(amount,kind,decision="dbca247eff24218b01939c8b5be2fe351b1e89f790057ba0f9bc882fac659adb"){
 const body=beginCell().storeUint(0x43480103,32).storeUint(48514785071n,128).storeBuffer(Buffer.from(decision,"hex")).storeUint(kind,8).endCell();
 const msg=internal({to:seller,value:amount,body,bounce:true});
 return beginCell().store(storeMessage({...msg,info:{...msg.info,src:vault}})).endCell();
}
test("exact payout identity, recipient, amount and decision",()=>{
 assert.equal(inspectPayoutMessage(payout(10000000n,1),1).amountNano,"10000000");
 assert.throws(()=>inspectPayoutMessage(payout(10000001n,1),1),/amount mismatch/);
 assert.throws(()=>inspectPayoutMessage(payout(10000000n,1,"f".repeat(64)),1),/decision/);
 assert.throws(()=>inspectPayoutMessage(payout(10000000n,1),3));
});
