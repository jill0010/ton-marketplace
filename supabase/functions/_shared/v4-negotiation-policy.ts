export const NEGOTIATION_FEE_NANO="1000000000";
export function normalizeTelegramContact(value:unknown):string{
 if(typeof value!=="string"||value.length>64)throw Error("Invalid Telegram username");
 const handle=value.trim().replace(/^@/,"");
 if(!/^[A-Za-z][A-Za-z0-9_]{3,30}[A-Za-z0-9]$/.test(handle))throw Error("Invalid Telegram username");
 return handle.toLowerCase();
}
export function negotiationListingEligible(row:{status?:unknown;delivery_mode?:unknown;listing_kind?:unknown;product_metadata?:Record<string,unknown>|null},now:number){
 const meta=row.product_metadata;
 const expiry=meta?.v4_sale_expires_at;
 return row.status==="listed"&&row.delivery_mode==="escrow"&&row.listing_kind!=="auction"&&meta?.chain_version==="v4-mainnet"&&
 typeof expiry==="number"&&Number.isSafeInteger(expiry)&&(expiry===0||expiry>now);
}
