import {offlineCopy,reviewedCopy} from "../supabase/functions/_shared/v4-ads-localization.ts";
Deno.test("offline exact phrase and fail closed",()=>{if(offlineCopy("Beautiful gifts","Explore our collection","zh")?.title!=="精美礼物"||offlineCopy("Beautiful gifts","Save 20%","zh")!==null)throw Error("dictionary");});
Deno.test("reviewed copy binds to exact original",()=>{const row={source_title:"A",source_description:"B",copy:{title:"甲",description:"乙"}};if(reviewedCopy("A","B",row)?.title!=="甲"||reviewedCopy("A","Changed",row)!==null)throw Error("stale translation");});
