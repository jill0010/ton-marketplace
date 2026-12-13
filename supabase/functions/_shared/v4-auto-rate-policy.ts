// Exact integer arithmetic; only fixed GRAM/USDT spot markets (native TON coin).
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
export function deriveV4AutoRate(okx:unknown,gate:unknown,now:number,previousMicros:bigint,previousObserved:number){
 if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(previousObserved)||previousObserved<0||previousMicros<0n||previousMicros>1000000000n)throw Error("Invalid prior quote");
 const o=okx as {code?:unknown;data?:Array<{instId?:unknown;instType?:unknown;bidPx?:unknown;askPx?:unknown;ts?:unknown}>};
 const g=gate as {current?:unknown;update?:unknown;bids?:unknown[][];asks?:unknown[][]};
 if(o?.code!=="0"||o.data?.length!==1||o.data[0].instId!=="GRAM-USDT"||o.data[0].instType!=="SPOT"||!Array.isArray(g?.bids)||!Array.isArray(g?.asks)||g.bids.length!==1||g.asks.length!==1||!Array.isArray(g.bids[0])||!Array.isArray(g.asks[0])||g.bids[0].length!==2||g.asks[0].length!==2)throw Error("Unexpected market response");
 const x=book(o.data[0].bidPx,o.data[0].askPx,o.data[0].ts,now);
 // Gate returns no symbol: the caller pins the HTTPS GRAM_USDT spot URL and disallows redirects.
 const current=stamp(g.current,now),updated=stamp(g.update,now);
 if(updated>current)throw Error("Stale spot quote");
 const y=book(g.bids[0][0],g.asks[0][0],updated,now);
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
