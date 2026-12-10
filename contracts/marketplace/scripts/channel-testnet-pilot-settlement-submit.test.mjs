import test from "node:test";
import assert from "node:assert/strict";
import {inspectSignedPilot} from "./channel-testnet-pilot-settlement-submit.mjs";
import {inspectPayoutMessage} from "./channel-testnet-pilot-settlement-receipts.mjs";
import {Address,beginCell,internal,storeMessage} from "@ton/core";
test("real pilot settlement rejects incomplete or synthetic signatures",()=>{
 for(const r of [null,{}, {syntheticFixtureOnly:true,quorumVerified:true}])assert.throws(()=>inspectSignedPilot(r));
});
test("payout verifier binds amount, numeric order and statement",()=>{
 const P={vault:"0:6a8ce8060aaaab5ca06a260bf90a46fe2ed614b3d546c358445c7a7166beb7de",statementHash:"a".repeat(64)};
 const seller=Address.parse("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu");
 const make=(amount,id)=>{const m=internal({to:seller,value:amount,body:beginCell().storeUint(0x43480103,32).storeUint(id,128).storeBuffer(Buffer.from(P.statementHash,"hex")).storeUint(1,8).endCell()});m.info.src=Address.parseRaw(P.vault);return beginCell().store(storeMessage(m)).endCell()};
 const id=BigInt("0x3910f03d511c48f5bfb4ba430ab3c760");
 assert.equal(inspectPayoutMessage(make(10000000n,id),1,P).amountNano,"10000000");
 assert.throws(()=>inspectPayoutMessage(make(9999999n,id),1,P));
 assert.throws(()=>inspectPayoutMessage(make(10000000n,1n),1,P));
});
