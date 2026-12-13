import {beginCell} from "npm:@ton/core";
import {parseUnifiedSaleTerms,usdtMicros,quoteAnchorNano,nanoToTon,assertUnifiedOriginalReceipt} from "./marketplace-v4-sale-terms.ts";
function check(v:boolean){if(!v)throw Error("Assertion failed")}
function rejects(f:()=>unknown){let failed=false;try{f()}catch{failed=true}check(failed)}
Deno.test("Unified listing amount and original receipt are exact",()=>{
 const terms=parseUnifiedSaleTerms({expiresAt:2000000000,anchorMicros:usdtMicros("1000")});
 const price=quoteAnchorNano(terms.anchorMicros,"4000000");
 check(price===250000000000n&&nanoToTon(price)==="250.000000000");
 check(quoteAnchorNano("1","3000000")===334n);
 const cell=beginCell().storeUint(7,256).storeUint(3,8).storeCoins(price).storeUint(terms.expiresAt,32).storeUint(BigInt(terms.anchorMicros),64).endCell();
 assertUnifiedOriginalReceipt(cell.beginParse(),{itemIndex:7n,kind:3,price,terms});
 rejects(()=>assertUnifiedOriginalReceipt(cell.beginParse(),{itemIndex:7n,kind:3,price,terms:{...terms,anchorMicros:"0"}}));
 rejects(()=>assertUnifiedOriginalReceipt(cell.beginParse(),{itemIndex:7n,kind:3,price:price+1n,terms}));
 rejects(()=>parseUnifiedSaleTerms({expiresAt:-1,anchorMicros:"0"}));
 rejects(()=>usdtMicros("1.0000001"));
 rejects(()=>quoteAnchorNano("1000000000","0"));
});

import {SALE_DURATION_OPTIONS,saleExpiryFromDuration,manualSaleCycleEnd} from "./marketplace-v4-sale-terms.ts";
Deno.test("Unified fixed-price and future auction durations",()=>{
 check(SALE_DURATION_OPTIONS.map(x=>x.seconds).join(",")==="0,15552000,2592000,604800,86400,600");
 check(saleExpiryFromDuration(600,2000000000)===2000000600);
 check(saleExpiryFromDuration(15552000,2000000000)===2015552000);
 check(saleExpiryFromDuration(0,2000000000)===0);
 rejects(()=>saleExpiryFromDuration(259200,2000000000));
});
Deno.test("Admin manual cycles roll at the original database time and never reopen terminal listings",()=>{
 const start=Date.parse("2026-12-07T00:00:00Z");
 const product={status:"listed",deliveryMode:"manual",listingMode:"sale",createdAt:new Date(start).toISOString(),productMetadata:{admin_sale_cycle_seconds:600}};
 check(manualSaleCycleEnd(product,start)===start+600000);
 check(manualSaleCycleEnd(product,start+599999)===start+600000);
 check(manualSaleCycleEnd(product,start+600000)===start+1200000);
 check(manualSaleCycleEnd(product,start+1850000)===start+2400000);
 for(const patch of [{status:"sold"},{status:"delisted"},{status:"draft"},{deliveryMode:"escrow"},{listingMode:"auction"},{productMetadata:{admin_sale_cycle_seconds:0}},{productMetadata:{admin_sale_cycle_seconds:259200}}])check(manualSaleCycleEnd({...product,...patch},start)===null);
});

import {newListingPricePolicy} from "./marketplace-v4-sale-terms.ts";
Deno.test("New listing USD-equivalent limits use exact boundaries, anchor and listing mode",()=>{
 const fixed={mode:"fixed" as const,rateMicros:"1000000",durationSeconds:0};
 const evaluate=(priceNano:bigint,patch:Partial<Parameters<typeof newListingPricePolicy>[0]>={})=>newListingPricePolicy({...fixed,priceNano,...patch});
 check(evaluate(6149999999n)==="LISTING_BELOW_MINIMUM");
 check(evaluate(6150000000n)===null);
 check(evaluate(8001000000000n)===null);
 check(evaluate(8001000000001n)==="LISTING_DURATION_TOO_LONG");
 check(evaluate(8001000000001n,{durationSeconds:2592000})===null);
 check(evaluate(8001000000001n,{durationSeconds:2592001})==="LISTING_DURATION_TOO_LONG");
 check(evaluate(8001000000001n,{mode:"auction"})===null);
 check(evaluate(6149999999n,{mode:"auction"})==="LISTING_BELOW_MINIMUM");
 check(evaluate(6150000000n,{anchorMicros:"6149999"})==="LISTING_BELOW_MINIMUM");
 check(evaluate(6150000000n,{anchorMicros:"6150000"})===null);
 check(evaluate(8001000000001n,{anchorMicros:"8001000000"})===null);
 check(evaluate(3075000000n,{rateMicros:"2000000"})===null);
 check(evaluate(3074999999n,{rateMicros:"2000000"})==="LISTING_BELOW_MINIMUM");
 rejects(()=>evaluate(6150000000n,{rateMicros:"0"}));
 rejects(()=>evaluate(6150000000n,{rateMicros:"1e6"}));
 rejects(()=>evaluate(0n));
 rejects(()=>evaluate(6150000000n,{durationSeconds:-1}));
});
