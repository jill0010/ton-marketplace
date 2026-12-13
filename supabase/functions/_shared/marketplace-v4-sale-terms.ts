// Shared pure integer quote and original listing receipt checks.
export type UnifiedSaleTerms={expiresAt:number;anchorMicros:string};
export function parseUnifiedSaleTerms(value:unknown):UnifiedSaleTerms{
 if(!value||typeof value!=="object"||!("expiresAt" in value)||!("anchorMicros" in value))throw Error("Missing unified sale terms");
 const {expiresAt,anchorMicros}=value;
 if(typeof expiresAt!=="number"||!Number.isSafeInteger(expiresAt)||expiresAt<0||expiresAt>0xffffffff||
 typeof anchorMicros!=="string"||!/^(0|[1-9]\d{0,15})$/.test(anchorMicros)||BigInt(anchorMicros)>1000000000000000n)throw Error("Invalid unified sale terms");
 return {expiresAt,anchorMicros};
}
export function usdtMicros(value:string):string{
 if(!/^\d{1,10}(\.\d{1,6})?$/.test(value))throw Error("Invalid USDT amount");
 const [w,d=""]=value.split(".");
 const n=BigInt(w)*1000000n+BigInt(d.padEnd(6,"0"));
 if(n<=0n||n>1000000000000000n)throw Error("USDT amount outside range");
 return n.toString();
}
export function quoteAnchorNano(anchor:string,rate:string):bigint{
 const a=BigInt(parseUnifiedSaleTerms({expiresAt:0,anchorMicros:anchor}).anchorMicros);
 if(!/^[1-9]\d{0,9}$/.test(rate)||BigInt(rate)>1000000000n||a===0n)throw Error("Invalid anchor rate");
 const r=BigInt(rate),n=(a*1000000000n+r-1n)/r;
 if(n>1000000000000000000n)throw Error("Anchor price outside range");
 return n;
}
export function nanoToTon(n:bigint):string{
 if(n<0n||n>1000000000000000000n)throw Error("Invalid price");
 return (n/1000000000n).toString()+"."+(n%1000000000n).toString().padStart(9,"0");
}
type ReceiptSlice={loadUintBig(bits:number):bigint;loadUint(bits:number):number;loadCoins():bigint;endParse():void};
export function assertUnifiedOriginalReceipt(s:ReceiptSlice,expected:{itemIndex:bigint;kind:number;price:bigint;terms:UnifiedSaleTerms}){
 const terms=parseUnifiedSaleTerms(expected.terms);
 if(s.loadUintBig(256)!==expected.itemIndex||s.loadUint(8)!==expected.kind||s.loadCoins()!==expected.price||
 s.loadUint(32)!==terms.expiresAt||s.loadUintBig(64)!==BigInt(terms.anchorMicros))throw Error("Original unified listing receipt mismatch");
 s.endParse();
}

 // Shared fixed-price and future auction duration policy.
export const SALE_DURATION_OPTIONS=[
 {seconds:0,en:"Indefinite",zh:"永久出售"},
 {seconds:15552000,en:"180 days",zh:"180 天"},
 {seconds:2592000,en:"30 days",zh:"30 天"},
 {seconds:604800,en:"7 days",zh:"7 天"},
 {seconds:86400,en:"24 hours",zh:"24 小时"},
 {seconds:600,en:"10 minutes",zh:"10 分钟"},
] as const;
export function saleDurationSeconds(value:unknown):number{
 if(typeof value!=="number"||!SALE_DURATION_OPTIONS.some(x=>x.seconds===value))throw Error("Unsupported sale duration");
 return value;
}
export function saleExpiryFromDuration(seconds:number,nowSeconds:number):number{
 const duration=saleDurationSeconds(seconds);
 if(!Number.isSafeInteger(nowSeconds)||nowSeconds<0||nowSeconds>0xffffffff-duration)throw Error("Invalid sale start time");
 return duration===0?0:nowSeconds+duration;
}
// Only administrator-created manual fixed-price listings use this policy.
// The immutable database creation time anchors consecutive cycles; no job
// writes status='listed', no timer changes availability or custody.
export function manualSaleCycleEnd(product:{status:string;deliveryMode:string;listingMode?:string;createdAt:string;productMetadata?:Record<string,unknown>},nowMs:number):number|null{
 if(product.status!=="listed"||product.deliveryMode!=="manual"||product.listingMode!=="sale"||!Number.isFinite(nowMs))return null;
 const seconds=product.productMetadata?.admin_sale_cycle_seconds;
 if(typeof seconds!=="number"||seconds===0||!SALE_DURATION_OPTIONS.some(x=>x.seconds===seconds))return null;
 const start=Date.parse(product.createdAt),cycle=seconds*1000;
 if(!Number.isFinite(start)||nowMs<start)return null;
 const end=start+(Math.floor((nowMs-start)/cycle)+1)*cycle;
 return Number.isSafeInteger(end)?end:null;
}

// New listing admission only. TON/GRAM uses the trusted TON-USDT quote
// as the existing USD-equivalent pricing reference; anchored terms use
// the exact anchor amount, not the rounded-up native payment amount.
// Compare cross-products rather than rounded cents or JS floating point.
export const MIN_LISTING_USD_MICROS=6150000n;
export const LONG_FIXED_PRICE_USD_MICROS=8001000000n;
export const MAX_HIGH_PRICE_DURATION_SECONDS=2592000;
export type ListingPriceRejection="LISTING_BELOW_MINIMUM"|"LISTING_DURATION_TOO_LONG";
export function newListingPricePolicy(input:{priceNano:bigint;rateMicros:string;anchorMicros?:string;mode:"fixed"|"auction";durationSeconds:number}):ListingPriceRejection|null{
 const {priceNano,rateMicros,mode,durationSeconds}=input;
 if(priceNano<=0n||priceNano>1000000000000000000n||! /^[1-9]\d{0,9}$/.test(rateMicros)||BigInt(rateMicros)>1000000000n||
    !Number.isSafeInteger(durationSeconds)||durationSeconds<0||(mode!=="fixed"&&mode!=="auction"))throw Error("Invalid listing price policy input");
 const anchor=BigInt(parseUnifiedSaleTerms({expiresAt:0,anchorMicros:input.anchorMicros??"0"}).anchorMicros);
 const value=anchor>0n?anchor*1000000000n:priceNano*BigInt(rateMicros);
 if(value<MIN_LISTING_USD_MICROS*1000000000n)return "LISTING_BELOW_MINIMUM";
 if(mode==="fixed"&&value>LONG_FIXED_PRICE_USD_MICROS*1000000000n&&(durationSeconds===0||durationSeconds>MAX_HIGH_PRICE_DURATION_SECONDS))return "LISTING_DURATION_TOO_LONG";
 return null;
}
