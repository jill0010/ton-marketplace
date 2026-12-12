import {Address,beginCell,Cell} from "@ton/core"
// Testnet browser transport only. No production endpoint accepts these requests.
export const FIXTURE={auctionId:"46723074754526273",auction:"0:3941a8d963018e25bcc29dc5b0ad161033a5bc27eb7c4ae5d0426df78e9c3ac6",buyer:"0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d"} as const
const assert=(v:unknown,m:string)=>{if(!v)throw Error(m)}
export function auctionBidBody(bidId:string,principalNano:string,buyNow:boolean){
 assert(/^[1-9][0-9]{0,19}$/.test(bidId)&&BigInt(bidId)<(1n<<64n),"Invalid bid ID")
 assert(/^[1-9][0-9]{0,18}$/.test(principalNano)&&BigInt(principalNano)<=1000000000000000000n,"Invalid principal")
 return beginCell().storeUint(0x41554302,32).storeUint(BigInt(bidId),64).storeCoins(BigInt(principalNano)).storeBit(buyNow).endCell()
}
export function auctionCustodyBody(id:string,seller:string,auction:string){
 assert(/^[1-9][0-9]{0,18}$/.test(id)&&BigInt(id)<9223372036854775807n,"Invalid auction ID")
 return beginCell().storeUint(0x5fcc3d14,32).storeUint(BigInt(id),64).storeAddress(Address.parseRaw(auction)).storeAddress(Address.parseRaw(seller)).storeBit(false).storeCoins(10000000n).storeBit(false).endCell()
}
export type TestnetBuyNowRequest={network:"-3";from:string;validUntil:number;messages:[{address:string;amount:string;payload:string}]}
export function testnetBuyNowRequest(now:number):TestnetBuyNowRequest{
 assert(Number.isSafeInteger(now)&&now>0,"Invalid time")
 return {network:"-3",from:FIXTURE.buyer,validUntil:now+180,messages:[{address:Address.parseRaw(FIXTURE.auction).toString({testOnly:true,bounceable:true}),amount:"1200000000",payload:auctionBidBody("3","1000000000",true).toBoc().toString("base64")}]}
}
export function validateTestnetBuyNowRequest(value:unknown,now:number):TestnetBuyNowRequest{
 const r=value as TestnetBuyNowRequest
 assert(r&&r.network==="-3"&&r.from===FIXTURE.buyer&&Number.isSafeInteger(r.validUntil)&&r.validUntil>now&&r.validUntil<=now+180&&Array.isArray(r.messages)&&r.messages.length===1,"Wrong or expired testnet request")
 const expected=testnetBuyNowRequest(now),m=r.messages[0],e=expected.messages[0]
 assert(m&&m.address===e.address&&m.amount===e.amount&&typeof m.payload==="string"&&m.payload.length<=1024&&Cell.fromBase64(m.payload).equals(Cell.fromBase64(e.payload)),"Unexpected auction payment")
 // Return canonical data only: no pasted StateInit or extra messages.
 return {...expected,validUntil:r.validUntil}
}
