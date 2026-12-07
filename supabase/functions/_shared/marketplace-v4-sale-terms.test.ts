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
