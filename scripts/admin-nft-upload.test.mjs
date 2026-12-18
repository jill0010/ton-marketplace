import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {adminNftCors, adminNftOriginAllowed, adminNftPublishable} from "../supabase/functions/_shared/admin-nft-upload-policy.ts";
const nft={type:"username",verified_on_chain:true,address:"0:"+"a".repeat(64),collection_address:"0:"+"b".repeat(64),item_index:"123",image_url:null,source:"tonapi_or_toncenter_index"};
test("only approved exact origins; unknown origin rejected, no-origin cron supported",()=>{
 for(const origin of ["https://freegment.com","https://ton-marketplace-cvj.pages.dev"]){
  assert.equal(adminNftOriginAllowed(origin),true);
  assert.equal(new Headers(adminNftCors(origin)).get("Access-Control-Allow-Origin"),origin);
 }
 for(const origin of ["https://freegment.com.evil.test","http://freegment.com","null","https://evil.test"]){
  assert.equal(adminNftOriginAllowed(origin),false);
  assert.equal(new Headers(adminNftCors(origin)).get("Access-Control-Allow-Origin"),null);
 }
 assert.equal(adminNftOriginAllowed(null),true);
 assert.equal(new Headers(adminNftCors(null,", x-index-cron-secret")).get("Access-Control-Allow-Origin"),null);
 assert.match(new Headers(adminNftCors(null,", x-index-cron-secret")).get("Access-Control-Allow-Headers"),/x-index-cron-secret/);
});
test("verified username and phone number do not need images; fail closed on incomplete chain evidence",()=>{
 assert.equal(adminNftPublishable(nft),true);
 assert.equal(adminNftPublishable({...nft,type:"phone_number"}),true);
 for(const patch of [{verified_on_chain:false},{address:null},{collection_address:null},{item_index:null},{item_index:"-1"},{address:"bad"}]) assert.equal(adminNftPublishable({...nft,...patch}),false);
});
test("gift handling remains unchanged; no image means no admission",()=>{
 assert.equal(adminNftPublishable({...nft,type:"gift"}),false);
 assert.equal(adminNftPublishable({...nft,type:"gift",source:"telegram_web",verified_on_chain:false,address:null,image_url:"https://example.test/gift.png"}),true);
 assert.equal(adminNftPublishable({...nft,type:"gift",verified_on_chain:false,image_url:"https://example.test/gift.png"}),false);
});
test("both root-only Edge routes use origin policies and original auth checks; frontend guards both writes",()=>{
 const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 for(const name of ["admin-resolve-nft","telegram-nft-index-sync"]){
  const source=read("supabase/functions/"+name+"/index.ts");
  assert.ok(source.includes("adminNftOriginAllowed(origin)"));
  assert.ok(source.includes("legacyRootAccess("));
  assert.ok(source.includes("ADMIN_ONLY"));
 }
 const resolver=read("supabase/functions/admin-resolve-nft/index.ts");
 const named=resolver.slice(resolver.indexOf('if (parsed.kind === "username" || parsed.kind === "phone_number")'),resolver.indexOf("const chain = await readTonNft(parsed.value"));
 assert.ok(named.includes("readTonNft(item.nft_address"));
 assert.ok(named.includes("telegram_nft_collection_allowlist"));
 assert.ok(named.includes("image_url: null"));
 assert.ok(!named.includes("storeNftImage("));
 assert.ok(resolver.includes('await storeNftImage(service, page.image_url'));
 const page=read("src/pages/ProductAdminPage.tsx");
 assert.ok(page.includes("!adminNftPublishable(nft)"));
 assert.ok(page.includes("!adminNftPublishable(resolved)"));
 assert.ok(page.includes("resolvedIdentifier !== identifier.trim()"));
 assert.ok(page.includes('delivery_mode: "manual"'));
});
