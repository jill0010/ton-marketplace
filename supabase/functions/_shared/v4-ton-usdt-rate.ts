// Integer quote selection. Never use a browser-supplied rate or a single stale venue.
export type RateObservation={price:string;timestampMs:number};
function micros(price:string){
 if(typeof price!=="string"||!/^[0-9]{1,4}(\.[0-9]{1,12})?$/.test(price))throw Error("Invalid spot price");
 const [whole,fraction=""]=price.split(".");
 // Floor the rate to micro-USDT to avoid underpricing the seller.
 const n=BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,"0").slice(0,6));
 if(n<10000n||n>1000000000n)throw Error("Rate outside configured bounds");
 return n;
}
export function selectTonUsdtRate(a:RateObservation,b:RateObservation,now:number){
 if(!Number.isSafeInteger(now)||now<1)throw Error("Invalid observation time");
 for(const x of [a,b])if(!Number.isSafeInteger(x.timestampMs)||x.timestampMs>now+2000||x.timestampMs<now-60000)throw Error("Stale or future spot observation");
 const first=micros(a.price),second=micros(b.price),low=first<second?first:second,high=first<second?second:first;
 if((high-low)*10000n>low*100n)throw Error("Spot feeds disagree by more than 1%");
 const observedAt=Math.floor(Math.min(a.timestampMs,b.timestampMs,now)/1000);
 return {rateMicros:(low+(high-low)/2n).toString(),observedAt,expiresAt:observedAt+180};
}
