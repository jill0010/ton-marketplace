// Exact integer arithmetic; only fixed TON/USDT spot markets.
const SCALE=1000000000000n;
function price(value:unknown):bigint{
 if(typeof value!=="string"||!/^(?:0|[1-9]\d{0,3})(?:\.\d{1,12})?$/.test(value))throw Error("Invalid spot price");
 const [w,f=""]=value.split(".");
 const p=BigInt(w)*SCALE+BigInt(f.padEnd(12,"0"));
 if(p<=0n||p>1000n*SCALE)throw Error("Spot price out of range");
 return p;
}
function stamp(value:unknown,now:number):number{
 const v=typeof value==="string"&&/^\d{13}$/.test(value)?Number(value):value;
 if(typeof v!=="number"||!Number.isSafeInteger(v)||v>now||v<now-30000)throw Error("Stale spot quote");
 return v;
}
function book(b:unknown,a:unknown,time:unknown,now:number){
 const bid=price(b),ask=price(a);
 if(ask<bid||(ask-bid)*10000n>bid*100n)throw Error("Invalid or wide spot spread");
 return {mid:(bid+ask)/2n,ts:stamp(time,now)};
}
export function deriveV4AutoRate(okx:unknown,bybit:unknown,now:number,previousMicros:bigint,previousObserved:number){
 if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(previousObserved)||previousObserved<0||previousMicros<0n||previousMicros>1000000000n)throw Error("Invalid prior quote");
 const o=okx as {code?:unknown;data?:Array<{instId?:unknown;instType?:unknown;bidPx?:unknown;askPx?:unknown;ts?:unknown}>};
 const b=bybit as {retCode?:unknown;result?:{s?:unknown;b?:unknown[][];a?:unknown[][];ts?:unknown}};
 if(o?.code!=="0"||o.data?.length!==1||o.data[0].instId!=="TON-USDT"||o.data[0].instType!=="SPOT"||b?.retCode!==0||b.result?.s!=="TONUSDT"||b.result.b?.length!==1||b.result.a?.length!==1)throw Error("Unexpected market response");
 const x=book(o.data[0].bidPx,o.data[0].askPx,o.data[0].ts,now);
 const y=book(b.result.b[0][0],b.result.a[0][0],b.result.ts,now);
 const lo=x.mid<y.mid?x.mid:y.mid,hi=x.mid>y.mid?x.mid:y.mid;
 if((hi-lo)*10000n>lo*100n)throw Error("Spot sources disagree");
 const micros=(x.mid+y.mid+1000000n)/2000000n;
 if(micros<=0n||micros>1000000000n)throw Error("Rate out of contract range");
 if(previousMicros>0n&&((micros>previousMicros?micros-previousMicros:previousMicros-micros)*10000n>previousMicros*500n))throw Error("Rate movement requires review");
 const observedAt=Math.floor(Math.min(x.ts,y.ts)/1000);
 if(observedAt<=previousObserved||observedAt>0xffffffff-300)throw Error("Nonmonotonic rate");
 return {micros,observedAt,expiresAt:observedAt+300};
}
export function autoRateDue(expiry:number,now:number){
 if(!Number.isSafeInteger(expiry)||expiry<0||!Number.isSafeInteger(now)||now<0)throw Error("Invalid expiry");
 return expiry<=now+90;
}
