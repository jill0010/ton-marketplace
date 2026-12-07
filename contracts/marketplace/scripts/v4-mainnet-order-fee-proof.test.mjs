import {test} from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary} from "@ton/core";
import {inspectV4OrderSettlementData} from "./v4-mainnet-order-fee-proof.mjs";
const addr=n=>Address.parse("0:"+n.toString(16).padStart(64,"0"));
const deployment={escrow:addr(1).toRawString(),coordinator:addr(2).toRawString(),treasury:addr(3).toRawString()};
const order={orderId:"1",productId:"2",queryId:"100",priceNano:"1000000001",buyer:addr(4).toRawString(),seller:addr(5).toRawString(),nft:addr(6).toRawString()};
function fixture(bps,{current=500,wrongAmount=false,wrongLiability=false}={}){
 const gross=BigInt(order.priceNano),fee=gross*BigInt(bps)/10000n,seller=gross-fee;
 const parties=beginCell().storeAddress(addr(4)).storeAddress(addr(5)).storeAddress(addr(3)).endCell();
 const asset=beginCell().storeAddress(addr(6)).storeAddress(addr(7)).storeUint(9,256).storeUint(3,64).endCell();
 const settlement=beginCell().storeCoins(gross).storeUint(bps,16).storeUint(1,8).storeCoins(fee+(wrongAmount?1n:0n)).storeCoins(seller).storeCoins(200000000n).endCell();
 const ops=beginCell();for(const n of [100,10,11,12,13,14,15,16])ops.storeUint(n,64);
 const extra=beginCell().storeRef(parties).storeRef(asset).storeRef(settlement).storeRef(ops.endCell()).endCell();
 const row=beginCell().storeUint(1,64).storeUint(2,64);for(const n of [5,2,2,2,0])row.storeUint(n,8);
 row.storeUint(1,32).storeRef(extra);
 const map=Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());map.set(1n,row.endCell());
 const orders=beginCell().storeDict(map).storeBit(0).storeBit(0).storeBit(0).endCell();
 const payouts=Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
 for(const [op,q,beneficiary,amount,kind] of [[11,14,5,seller,1],[12,15,3,fee,2]]){
  payouts.set(BigInt(op),beginCell().storeUint(1,64).storeUint(op,64).storeUint(q,64).storeAddress(addr(beneficiary))
   .storeCoins(amount+(wrongLiability&&kind===2?1n:0n)).storeUint(kind,8).storeUint(2,8).storeUint(1,32).endCell());
 }
 const purchase=beginCell().storeAddress(addr(2)).storeBit(1).storeBit(0).storeUint(3,16).storeAddress(addr(3)).storeBit(1)
  .storeUint(2,64).storeUint(4,64).storeBit(0).storeRef(orders).storeRef(beginCell().storeDict(payouts).storeBit(0).endCell()).endCell();
 return beginCell().storeAddress(addr(8)).storeAddress(addr(1)).storeBit(1).storeUint(3,64).storeUint(4,64)
  .storeBit(0).storeBit(0).storeBit(0).storeRef(purchase).storeUint(current,16).endCell();
}
const input={order,deployment,escrowId:"3",releaseQuery:"10"};
test("historical V4 fee is immutable despite current setting; zero liability requires no platform receipt",()=>{
 for(const bps of [0,1,300,500]){
  const result=inspectV4OrderSettlementData(fixture(bps,{current: bps===500?0:500}),input);
  assert.equal(result.feeBps,bps);
  assert.equal(result.platformFeeNano,(BigInt(order.priceNano)*BigInt(bps)/10000n).toString());
  assert.equal(result.platformReceiptRequired,bps!==0);
  assert.equal(result.sellerQuery,"14");
 }
});
test("wrong historical amount, out-of-range fee, payout liability or order binding is rejected",()=>{
 assert.throws(()=>inspectV4OrderSettlementData(fixture(501),input));
 assert.throws(()=>inspectV4OrderSettlementData(fixture(300,{wrongAmount:true}),input));
 assert.throws(()=>inspectV4OrderSettlementData(fixture(0,{wrongLiability:true}),input));
 assert.throws(()=>inspectV4OrderSettlementData(fixture(300),{...input,order:{...order,queryId:"101"}}));
 assert.throws(()=>inspectV4OrderSettlementData(fixture(300),{...input,escrowId:"9"}));
});
