// Exact integer nanoton arithmetic shared by the customer UI and Edge Function.
export const AUCTION_RESERVE_NANO=200000000n
export const AUCTION_MAX_NANO=1000000000000000000n
export function auctionNano(value:string):bigint{
 if(!/^\d{1,10}(\.\d{1,9})?$/.test(value))throw Error("Invalid TON amount")
 const [whole,fraction=""]=value.split(".")
 const n=BigInt(whole)*1000000000n+BigInt(fraction.padEnd(9,"0"))
 if(n<=0n||n>AUCTION_MAX_NANO)throw Error("Invalid TON amount")
 return n
}
export function auctionTon(value:string|bigint):string{
 const n=BigInt(value),fraction=(n%1000000000n).toString().padStart(9,"0").replace(/0+$/,"")
 return (n/1000000000n).toString()+(fraction?"."+fraction:"")
}
export function auctionTerms(opening:string,buyNow:string){
 const a=auctionNano(opening),b=buyNow.trim()?auctionNano(buyNow):null
 if(b!==null&&b<=a)throw Error("Buy now must exceed opening bid")
 return {opening_nano:a.toString(),buy_now_nano:b?.toString()??null}
}
export function nextAuctionBid(opening:string,highest:string|null,step:string,bps:number):bigint{
 if(highest===null)return BigInt(opening)
 if(!Number.isInteger(bps)||bps<1||bps>10000)throw Error("Invalid step")
 const high=BigInt(highest),relative=(high*BigInt(bps)+9999n)/10000n
 return high+(relative>BigInt(step)?relative:BigInt(step))
}
