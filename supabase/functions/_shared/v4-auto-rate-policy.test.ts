import {deriveV4AutoRate,autoRateDue} from "./v4-auto-rate-policy.ts";
const now=1800000000000;
const okx={code:"0",data:[{instType:"SPOT",instId:"GRAM-USDT",bidPx:"4.00",askPx:"4.02",ts:String(now-1000)}]};
const gate={current:now-1000,update:now-2000,bids:[["4.01","2"]],asks:[["4.03","2"]]};
function reject(fn:()=>unknown){try{fn()}catch{return}throw Error("Expected rejection")}
Deno.test("two current spot books form a bounded integer quote",()=>{
 const q=deriveV4AutoRate(okx,gate,now,4000000n,0);
 if(q.micros!==4015000n||q.observedAt!==1799999998||q.expiresAt!==1800000298)throw Error("Unexpected quote");
 if(!autoRateDue(1090,1000)||autoRateDue(1091,1000))throw Error("Refresh interval");
});
Deno.test("reject stale, mismatched, wide or divergent books and excessive movement",()=>{
 for(const row of [{...okx.data[0],ts:String(now-31000)},{...okx.data[0],ts:String(now+1)},{...okx.data[0],instId:"TON-USD"},{...okx.data[0],askPx:"4.20"},{...okx.data[0],bidPx:"3.00",askPx:"3.01"}])reject(()=>deriveV4AutoRate({...okx,data:[row]},gate,now,0n,0));
 reject(()=>deriveV4AutoRate(okx,gate,now,3000000n,0));
 reject(()=>deriveV4AutoRate(okx,gate,now,4000000n,1799999998));
 for(const row of [{...gate,bids:[]},{...gate,update:now-31000},{...gate,current:now+1},{...gate,current:now-3000},{...gate,asks:[["4.50","2"]]},{...gate,bids:[["3.00","2"]],asks:[["3.01","2"]]}])reject(()=>deriveV4AutoRate(okx,row,now,0n,0));
 reject(()=>deriveV4AutoRate({...okx,data:[{...okx.data[0],instId:"TON-USDT"}]},gate,now,0n,0));
 reject(()=>deriveV4AutoRate(okx,{retCode:0,result:{s:"TONUSDT",b:[["4.01","2"]],a:[["4.03","2"]],ts:now-2000}},now,0n,0));
});
