import {normalizeTelegramContact,negotiationListingEligible,NEGOTIATION_FEE_NANO} from "./v4-negotiation-policy.ts";
function reject(fn:()=>unknown){try{fn()}catch{return}throw Error("Expected rejection")}
Deno.test("contact handles are normalized and not arbitrary links",()=>{
 if(normalizeTelegramContact("@Example_Seller")!=="example_seller"||NEGOTIATION_FEE_NANO!=="1000000000")throw Error("Invalid normalization");
 for(const value of ["https://t.me/example","@abcd","@abc d","@example/1","@example_","",null])reject(()=>normalizeTelegramContact(value));
});
Deno.test("only active fixed-price V4 listings support new negotiation",()=>{
 const row={status:"listed",delivery_mode:"escrow",listing_kind:"sale",product_metadata:{chain_version:"v4-mainnet",v4_sale_expires_at:0}};
 if(!negotiationListingEligible(row,100))throw Error("Expected active");
 for(const item of [{...row,status:"sold"},{...row,listing_kind:"auction"},{...row,delivery_mode:"manual"},{...row,product_metadata:{...row.product_metadata,v4_sale_expires_at:99}},{...row,product_metadata:{...row.product_metadata,chain_version:"v3-mainnet"}}])if(negotiationListingEligible(item,100))throw Error("Unexpected eligibility");
});
