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
