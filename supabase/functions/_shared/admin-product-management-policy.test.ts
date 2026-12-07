import {actionAllowed,isUnboundManual,validPrice} from "./admin-product-management-policy.ts";
const item={status:"listed",delivery_mode:"manual",listing_kind:"fixed_price",marketplace_contract_address:null,marketplace_product_id:null,marketplace_query_id:null,escrow_id:null,seller_wallet_raw:null};
const check=(v:boolean)=>{if(!v)throw Error("admin guard failure")};
Deno.test("Admin changes preserve bound, sold and historical listings",()=>{
 check(isUnboundManual(item));check(actionAllowed(item,"delist",false));check(!actionAllowed(item,"delete",false));check(actionAllowed({...item,status:"delisted"},"delete",false));
 for(const p of [{...item,status:"sold"},{...item,delivery_mode:"escrow"},{...item,listing_kind:"auction"},{...item,escrow_id:"1"},{...item,seller_wallet_raw:"x"}])for(const a of ["delete","delist","edit"])check(!actionAllowed(p,a,false));
 for(const a of ["delete","delist","edit"])check(!actionAllowed({...item,status:"delisted"},a,true));
 check(validPrice("0.000000001")&&!validPrice("1e3")&&!validPrice("0")&&!validPrice("1000000001"));
});
