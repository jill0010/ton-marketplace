// Shared exact receipt matcher for custody-first V4 listing. Input snapshots
// must come from server-pinned contract getters. No broadcast or DB permission.
type Identity = {seller:string;nftItem:string;collection:string;itemIndex:bigint;kind:number};
type Expected = Identity & {productId:bigint;escrowId:bigint;price:bigint};
type Product = Identity & {id:bigint;escrowId:bigint;queryId:bigint;price:bigint;status:number};
type RecordSnapshot = Identity & {escrowId:bigint;productId:bigint;queryId:bigint;status:number};
// Canonical decimal only; never convert through JS Number.
export function parseV4ItemIndex(value:unknown):bigint|null{
 if(typeof value!=="string"||!/^(0|[1-9][0-9]{0,77})$/.test(value))return null;
 const n=BigInt(value);return n<(1n<<256n)?n:null;
}
export function matchV4ListingReceipt(expected:Expected,product:Product,record:RecordSnapshot):boolean {
 const keys = ["seller","nftItem","collection","itemIndex","kind"] as const;
 return typeof expected.itemIndex==="bigint"&&expected.itemIndex>=0n&&expected.itemIndex<(1n<<256n)&&expected.productId>0n&&expected.escrowId>0n&&expected.price>0n&&
   product.id===expected.productId&&record.productId===expected.productId&&
   product.escrowId===expected.escrowId&&record.escrowId===expected.escrowId&&
   product.queryId>0n&&product.queryId===record.queryId&&
   product.price===expected.price&&product.status===2&&record.status===1&&
   keys.every(k=>product[k]===expected[k]&&record[k]===expected[k]);
}
