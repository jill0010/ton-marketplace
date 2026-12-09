import {Address, Cell} from "@ton/core";
import {premiumTonUsdtTransaction as build,PREMIUM_TON_USDT_MASTER,PREMIUM_TON_USDT_RECEIVER} from "../../../src/lib/premiumTonPayment.ts";
const sender="0:"+"1".repeat(64),jetton="0:"+"2".repeat(64),now=Date.parse("2026-12-09T00:00:00Z");
const invoice={orderId:"12345678-1234-4234-8234-123456789abc",currency:"USDT",network:"TON",paymentAddress:PREMIUM_TON_USDT_RECEIVER,tokenIdentifier:PREMIUM_TON_USDT_MASTER,amount:"11.500000",expiresAt:new Date(now+1800000).toISOString(),tonWallet:jetton,buyerWallet:sender};
function ok(v:boolean){if(!v)throw Error("Unexpected payment payload")}
function reject(fn:()=>unknown){let failed=false;try{fn()}catch{failed=true}ok(failed)}
Deno.test("one standard TEP-74 transfer, exact micro-USDT, bounded native gas",()=>{
 const tx=build(invoice,sender,11.50,now);ok(tx.network==="-239"&&tx.messages.length===1&&tx.messages[0].amount==="100000000"&&Address.parse(tx.messages[0].address).equals(Address.parse(jetton)));
 const s=Cell.fromBase64(tx.messages[0].payload).beginParse();ok(s.loadUint(32)===0x0f8a7ea5);s.loadUintBig(64);ok(s.loadCoins()===11500000n);ok(s.loadAddress().equals(Address.parse(invoice.paymentAddress)));ok(s.loadAddress().equals(Address.parse(sender)));ok(!s.loadBit()&&s.loadCoins()===1n&&s.loadBit());const comment=s.loadRef().beginParse();ok(comment.loadUint(32)===0&&comment.loadStringTail()===invoice.orderId);
});
Deno.test("reject wrong token, wrong receiver, buyer, amount and expiry",()=>{
 for(const change of [{tokenIdentifier:jetton},{paymentAddress:jetton},{buyerWallet:jetton},{amount:"11.510000"},{amount:"11.499999"},{network:"TRX"},{expiresAt:new Date(now).toISOString()},{tonWallet:sender}])reject(()=>build({...invoice,...change},sender,11.50,now));
});
