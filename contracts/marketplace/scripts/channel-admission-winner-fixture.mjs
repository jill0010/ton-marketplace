// Shared synthetic account fixture for R1 review tests; not a deployed contract.
import {Address,Dictionary,beginCell,storeAccount} from "@ton/core";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
const h=n=>n.toString(16).padStart(64,"0"),addr=n=>Address.parseRaw("0:"+h(n)),now=1700090001;
const code=beginCell().storeUint(123,16).endCell();
export function fixture(id=1,{rejected=false,unknown=false,feeBps=333,exhausted=false}={}){
 const admission=addr(id+100),seller=addr(id+200),buyer=addr(id+300),payer=addr(id+400),asset=h(id+500),price=1000000001n,reserve=200000000n,total=price+reserve;
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));[1n,2n,3n].forEach((k,i)=>keys.set(i,k));
 const terms=beginCell().storeUint(0x43414131,32).storeInt(-3,32).storeAddress(admission).storeUint(BigInt("0x"+asset),256).storeUint(1,64).storeBit(true).storeRef(beginCell().storeAddress(seller).storeCoins(price).storeCoins(reserve).storeUint(feeBps,16).endCell()).endCell();
 const w=beginCell().storeAddress(buyer).storeUint(id,128).storeUint(BigInt("0x"+h(id+600)),256).storeCoins(total).storeUint(0,8).endCell();
 const rs=Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()),pr=Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()),ce=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Bool());
 const ramount=(rejected||exhausted)?1200000000n:0n,deficit=exhausted?100000000n:0n,held=ramount-deficit;
 let rows=[],records=[{messageHash:h(id+1000),transactionHash:h(id+2000),sender:buyer.toRawString(),destination:admission.toRawString(),amountNano:String(total),kind:"accepted"}];
 if(rejected||exhausted){const r=beginCell().storeAddress(payer).storeUint(99,128).storeUint(99,256).storeCoins(ramount).storeUint(1,8).endCell();rs.set(1n,r);const m={messageHash:h(id+3000),transactionHash:h(id+4000),sender:payer.toRawString(),destination:admission.toRawString(),amountNano:String(ramount),kind:"rejected"};records.push(m);rows.push({index:"1",payer:m.sender,receiptHash:r.hash().toString("hex"),messageHash:m.messageHash,transactionHash:m.transactionHash,amountNano:m.amountNano,reason:1})}
 if(exhausted){
 const dispatchHash=h(id+8000);
 pr.set(1n,beginCell().storeUint(3,8).storeUint(3,8).storeCoins(held).storeUint(BigInt("0x"+dispatchHash),256).endCell());
 rows[0].progress={status:3,attempt:3,returnedNano:String(held),dispatchHash};
 }
 const ledger=beginCell().storeDict(rs).storeDict(pr).storeDict(ce).storeCoins(held).storeCoins(0).storeCoins(0).storeCoins(deficit).endCell();
 const data=beginCell().storeUint(BigInt("0x"+asset),256).storeInt(-3,32).storeDict(keys).storeUint(1,64).storeBit(false).storeRef(terms).storeRef(w).storeUint(1700000000,64).storeCoins(total).storeCoins(ramount).storeUint(rejected||exhausted?1:0,64).storeRef(ledger).endCell();
 const balance=total+held+200000000n+(unknown?1000n:0n);
 const account={addr:admission,storageStats:{used:{cells:1n,bits:1n},storageExtra:null,lastPaid:1700000000,duePayment:null},storage:{lastTransLt:1n,balance:{coins:balance},state:{type:"active",state:{code,data}}}};
 const root=beginCell().storeBit(true).store(storeAccount(account)).endCell(),accountBoc=root.toBoc(),pin={networkGlobalId:-3,admission:admission.toRawString(),assetCommitment:asset,stateHash:root.hash().toString("hex"),codeHash:code.hash().toString("hex")};
 const inbounds=records.map(({kind,...m})=>m);if(unknown)inbounds.push({messageHash:h(id+5000),transactionHash:h(id+6000),sender:payer.toRawString(),destination:pin.admission,amountNano:"1000"});
 const snapshot={...pin,head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64),acceptedPrincipal:String(total),rejectedPrincipal:String(ramount),rejectedCount:String(rows.length),balanceNano:String(balance),accounting:{held:String(held),inFlight:"0",paid:"0",deficit:String(deficit)},receipts:rows,records,inbounds};
 const decision={...pin,snapshotHash:reviewAdmissionFundsRecovery(snapshot).snapshotHash,epoch:"1",orderId:id.toString(16).padStart(32,"0"),receiptHash:w.hash().toString("hex"),quoteHash:h(id+600),termsHash:terms.hash().toString("hex"),evidenceHash:h(id+7000),expiresAt:now+300,outcome:"delivery_review",ownership:"recipient_owner",costsNano:"10000001"};
 return {accountBoc,pin,snapshot,openingOperatingNano:"200000000",decision,now};
}
