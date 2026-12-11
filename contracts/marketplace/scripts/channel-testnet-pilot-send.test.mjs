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

test("only the exact third refund pilot may use the reversed wallet pair",()=>{
 const swapped={...order,id:"06058983-0d06-4c8a-ae44-3544d24748fd",buyerWallet:order.sellerWallet,sellerWallet:order.buyerWallet,chatId:"-1006021261269",sellerTelegramId:"6372154692",buyerTelegramId:"6259477590",recipientTelegramId:"6259477590"};
 assert.doesNotThrow(()=>validatePilotSendOrder(swapped));
 for(const patch of [{id:order.id},{chatId:"-100123"},{recipientTelegramId:"333"},{priceNano:"20000000"},{buyerWallet:order.buyerWallet},{networkGlobalId:-239}])assert.throws(()=>validatePilotSendOrder({...swapped,...patch}));
 assert.throws(()=>validatePilotSendOrder({...order,id:"3910f03d-511c-48f5-bfb4-ba430ab3c760"}));
 assert.throws(()=>validatePilotSendOrder({...swapped,id:"c6748931-ec33-4cfc-b3f3-d7f402fe973b",chatId:"-1002109025732"}));
 assert.throws(()=>validatePilotSendOrder({...order,id:"c6748931-ec33-4cfc-b3f3-d7f402fe973b"}));
});
