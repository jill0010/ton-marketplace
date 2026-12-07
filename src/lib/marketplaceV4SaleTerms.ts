import {Address,beginCell,toNano,fromNano} from "@ton/core";
import type {PublishProductV2Input} from "./marketplaceV2.ts";
export type V4SaleTerms={expiresAt:number;anchorMicros:string};
export function usdtMicros(value:string):bigint {
 if(!/^\d{1,10}(\.\d{1,6})?$/.test(value.trim()))throw Error("Invalid USDT amount");
 const [w,d=""]=value.trim().split(".");
 const n=BigInt(w)*1000000n+BigInt(d.padEnd(6,"0"));
 if(n<=0n||n>1000000000000000n)throw Error("USDT amount out of range");
 return n;
}
export function anchoredTonPrice(anchor:string,rate:string):string {
 if(!/^[1-9]\d{0,15}$/.test(anchor)||!(/^[1-9]\d{0,9}$/.test(rate)))throw Error("Invalid anchor or rate");
 const a=BigInt(anchor),r=BigInt(rate),n=(a*1000000000n+r-1n)/r;
 if(a>1000000000000000n||r>1000000000n||n>1000000000000000000n)throw Error("Anchor quote out of range");
 return fromNano(n);
}
export function buildPublishProductV4Payload(input:PublishProductV2Input,terms:V4SaleTerms):string {
 if(!Number.isSafeInteger(terms.expiresAt)||terms.expiresAt<0||terms.expiresAt>0xffffffff||
 !/^\d{1,16}$/.test(terms.anchorMicros)||BigInt(terms.anchorMicros)>1000000000000000n)throw Error("Invalid sale terms");
 const price=toNano(input.priceTon);
 if(price<=0n||price>1000000000000000000n||![1,2,3].includes(input.kind)||input.expectedProductId<=0n||
 input.queryId<=0n||input.expectedProductId>=1n<<64n||input.queryId>=1n<<64n||
 input.itemIndex<0n||input.itemIndex>=1n<<256n)throw Error("Invalid listing");
 const extra=beginCell().storeUint(input.itemIndex,256).storeUint(input.kind,8).storeCoins(price)
 .storeUint(terms.expiresAt,32).storeUint(BigInt(terms.anchorMicros),64).endCell();
 return beginCell().storeUint(0x71b00207,32).storeUint(input.expectedProductId,64).storeUint(input.queryId,64)
 .storeAddress(Address.parse(input.nftItem)).storeAddress(Address.parse(input.collection)).storeRef(extra).endCell().toBoc().toString("base64");
}
