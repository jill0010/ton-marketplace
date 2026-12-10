import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell} from "@ton/core";
import {validatePilotSendOrder,checkPilotAccount} from "./channel-testnet-pilot-send.mjs";
const order={id:"12345678-1234-1234-1234-123456789abc",state:"pilot_locked",networkGlobalId:-3,feeBps:0,intent:{state:"prepared"},buyerWallet:Address.parse("0QASRB4XGtN81Pwaef6fWnSJyRwwJEvbbPn-ksz0KQI-bFa0").toRawString(),sellerWallet:Address.parse("0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu").toRawString(),priceNano:"10000000"};
test("only previously exercised testnet pair and prepared intent",()=>{
 assert.doesNotThrow(()=>validatePilotSendOrder(order));
 for(const patch of [{networkGlobalId:-239},{state:"reserved"},{intent:{state:"funded"}},{buyerWallet:order.sellerWallet},{priceNano:"1000000001"},{id:"00000000-0000-0000-0000-000b4bb4df2f"}])assert.throws(()=>validatePilotSendOrder({...order,...patch}));
});
test("reject nonempty deployment, mismatched data and expired funding",()=>{
 const c=beginCell().storeUint(42,8).endCell(),boc=c.toBoc().toString("base64"),hash=c.hash().toString("hex");
 const candidate={networkGlobalId:-3,payUntil:1700000300,codeHash:hash,dataHash:hash};
 assert.equal(checkPilotAccount("before",{state:"uninitialized",balance:"0"},candidate,1700000000),true);
 assert.equal(checkPilotAccount("deployed",{state:"active",balance:"200000000",code:boc,data:boc},candidate,1700000000),true);
 assert.throws(()=>checkPilotAccount("before",{state:"uninitialized",balance:"1"},candidate,1700000000));
 assert.throws(()=>checkPilotAccount("deployed",{state:"active",balance:"200000000",code:boc,data:boc},{...candidate,dataHash:"f".repeat(64)},1700000000));
 assert.throws(()=>checkPilotAccount("deployed",{state:"active",balance:"200000000",code:boc,data:boc},candidate,1700000290));
});
