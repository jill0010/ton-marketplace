// V4 historical Marketplace state decoder. Input must be the exact data
// cell authenticated by the native Mainnet reader; this pure decoder does
// not independently prove a block or authorize any database write.
import {Dictionary,loadMessage} from "@ton/core";
function check(ok,label){if(!ok)throw Error("V4 fee proof: "+label);}
const raw=a=>a.toRawString();
function dict(s){if(s.loadBit())s.loadRef();}
function done(s){check(s.remainingBits===0&&s.remainingRefs===0,"unexpected storage tail");}
function uint(s,n=64){return s.loadUintBig(n).toString();}
export function inspectV4OrderSettlementData(data,{order,deployment,escrowId,releaseQuery}){
 const root=data.beginParse();
 root.loadAddress();
 check(raw(root.loadAddress())===deployment.escrow&&root.loadBit(),"escrow binding");
 root.loadUintBig(64);root.loadUintBig(64);dict(root);dict(root);dict(root);
 const purchase=root.loadRef().beginParse();
 const currentFee=root.loadUint(16);done(root);check(currentFee<=500,"invalid current fee");
 check(raw(purchase.loadAddress())===deployment.coordinator&&purchase.loadBit(),"coordinator binding");
 dict(purchase);check(purchase.loadUint(16)===3,"purchase schema");
 check(raw(purchase.loadAddress())===deployment.treasury&&purchase.loadBit(),"treasury binding");
 purchase.loadUintBig(64);purchase.loadUintBig(64);dict(purchase);
 const orders=purchase.loadRef().beginParse(),payouts=purchase.loadRef().beginParse();done(purchase);
 const orderMap=orders.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
 const cell=orderMap.get(BigInt(order.orderId));check(cell,"order missing");
 const s=cell.beginParse();
 check(uint(s)===order.orderId&&uint(s)===order.productId,"order identity");
 check(s.loadUint(8)===5&&s.loadUint(8)===2&&s.loadUint(8)===2&&s.loadUint(8)===2,"order delivery or payout state");
 s.loadUint(8);s.loadUint(32);
 const extra=s.loadRef().beginParse();done(s);
 const parties=extra.loadRef().beginParse(),asset=extra.loadRef().beginParse(),fee=extra.loadRef().beginParse(),ops=extra.loadRef().beginParse();done(extra);
 check(raw(parties.loadAddress())===order.buyer&&raw(parties.loadAddress())===order.seller&&raw(parties.loadAddress())===deployment.treasury,"order parties");done(parties);
 check(raw(asset.loadAddress())===order.nft,"NFT identity");asset.loadAddress();asset.loadUintBig(256);
 check(uint(asset)===escrowId,"escrow identity");done(asset);
 const gross=fee.loadCoins(),bps=fee.loadUint(16),rounding=fee.loadUint(8),platform=fee.loadCoins(),seller=fee.loadCoins(),reserve=fee.loadCoins();done(fee);
 check(gross>0n&&gross.toString()===order.priceNano&&bps<=500&&rounding===1&&reserve===200000000n&&
  platform===gross*BigInt(bps)/10000n&&seller===gross-platform,"immutable fee arithmetic");
 check(uint(ops)===order.queryId&&uint(ops)===releaseQuery,"payment or release query");
 const sellerOperation=uint(ops),platformOperation=uint(ops),refundOperation=uint(ops),
 sellerQuery=uint(ops),platformQuery=uint(ops),refundQuery=uint(ops);done(ops);
 check(new Set([sellerOperation,platformOperation,refundOperation]).size===3&&
  new Set([sellerQuery,platformQuery,refundQuery]).size===3&&
  [sellerOperation,platformOperation,refundOperation,sellerQuery,platformQuery,refundQuery].every(x=>x!=="0"),"invalid operation identity");
 const payoutMap=payouts.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
 function liability(operation,query,beneficiary,amount,kind){
  const c=payoutMap.get(BigInt(operation));check(c,"missing payout liability");
  const p=c.beginParse();
  check(uint(p)===order.orderId&&uint(p)===operation&&uint(p)===query&&raw(p.loadAddress())===beneficiary&&
   p.loadCoins()===amount&&p.loadUint(8)===kind&&p.loadUint(8)===2,"payout liability mismatch");
  p.loadUint(32);done(p);
 }
 liability(sellerOperation,sellerQuery,order.seller,seller,1);
 liability(platformOperation,platformQuery,deployment.treasury,platform,2);
 return Object.freeze({feeBps:bps,platformFeeNano:platform.toString(),sellerProceedsNano:seller.toString(),
  sellerOperation,platformOperation,sellerQuery,platformQuery,platformReceiptRequired:platform>0n});
}
export function requireNoV4PlatformTransfer(outbound){
 // A zero liability cannot have an outgoing platform payout, even to an
 // unexpected recipient. No fabricated zero-value receipt is accepted.
 for(const cell of outbound){
  const m=loadMessage(cell.beginParse());
  if(m.info.type==="internal"&&m.body.beginParse().remainingBits>=32)
   check(m.body.beginParse().loadUint(32)!==0x71b00102,"unexpected platform transfer for zero liability");
 }
}
