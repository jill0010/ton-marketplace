import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialProductAdminHandler,phaseOneDeniesAction} from "../../supabase/functions/_shared/w04-official-product-handler.mjs";
import {requiresOfficialPhaseOne} from "../../supabase/functions/_shared/w04-official-draft-postgres.mjs";
import {W04_FORMAL_URL,W04_FORMAL_ORIGIN} from "../../supabase/functions/_shared/w04-unified-target.mjs";

// Only denial checks. No identity, bearer, wallet, proof, live Auth or DB.
const key="ton:nft:0:"+"a".repeat(64);
const metadata={description:"fixture",price:{mode:"fixed_gram",amount:"1"}};
const denied=[
 ["upload_products",[{assetKey:key,kind:"username",metadata}]],
 ["resolve_identifiers",[{kind:"username",identifier:"fixture_name"}]],
 ["read_listings",[{assetKey:key}]],
 ["save_drafts",[{assetKey:key,kind:"username",expectedVersion:0,metadata}]],
 ["read_drafts",[{assetKey:key}]],
 ["publish_listing",[{assetKey:key,expectedVersion:1}]],
 ...["delist","renew","relist","reprice"].map(operation=>["change_published_listing",[{assetKey:key,expectedVersion:4,operation,...(operation==="reprice"?{price:metadata.price}:{})}]])
];
const rejectDependency=()=>assert.fail("denied action reached a dependency");
function run({projectUrl,origin,phaseOneOnly}){
 return createOfficialProductAdminHandler({
  pool:{connect:rejectDependency},
  auth:{getUser:rejectDependency,getClaims:rejectDependency},
  projectUrl,allowedOrigins:[origin],phaseOneOnly,
  prepareUpload:rejectDependency,preparePublished:rejectDependency,resolveGiftLink:rejectDependency
 });
}
function request(projectUrl,origin,action,items){
 return new Request(projectUrl+"/functions/v1/w04-official-product-admin",{
  method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({action,items})
 });
}
for(const [name,projectUrl,origin,phaseOneOnly] of [
 ["formal/default",W04_FORMAL_URL,W04_FORMAL_ORIGIN,undefined],
 ["formal/false",W04_FORMAL_URL,W04_FORMAL_ORIGIN,false],
 ["formal/true",W04_FORMAL_URL,W04_FORMAL_ORIGIN,true],
 ["isolated/restricted","https://isolated.invalid","https://isolated.invalid",true]
]){
 for(const [action,items] of denied)test(name+" denies "+action+(items[0]?.operation?"/"+items[0].operation:""),async()=>{
   // Test the actual pure guard independently of the unrelated Auth denial.
  assert.equal(phaseOneDeniesAction(projectUrl,phaseOneOnly,action),true);
  assert.equal(requiresOfficialPhaseOne(projectUrl,phaseOneOnly),true);
  const req=request(projectUrl,origin,action,items);
  const get=req.headers.get.bind(req.headers);
  let reads=0;
  req.headers.get=k=>{if(k.toLowerCase()==="authorization")reads++;return get(k);};
  const r=await run({projectUrl,origin,phaseOneOnly})(req);
  assert.equal(reads,0);
  assert.equal(r.status,403);
  assert.deepEqual(await r.json(),{success:false,error:"FORBIDDEN"});
 });
}
// Enabling the restriction grants no identity and cannot permit a read
// in the absence of a real authenticated session.
for(const [action,items] of [["check_access",[]],["list_admin_products",[{afterKey:null,pageSize:25}]]])test("formal unauthenticated "+action+" remains denied",async()=>{
 assert.equal(phaseOneDeniesAction(W04_FORMAL_URL,true,action),false);
 assert.equal(phaseOneDeniesAction("https://isolated.invalid",true,action),false);
 const req=request(W04_FORMAL_URL,W04_FORMAL_ORIGIN,action,items);
 const get=req.headers.get.bind(req.headers);
 let reads=0;
 req.headers.get=k=>{if(k.toLowerCase()==="authorization")reads++;return get(k);};
 const r=await run({projectUrl:W04_FORMAL_URL,origin:W04_FORMAL_ORIGIN,phaseOneOnly:true})(req);
 assert.equal(reads,1);
 assert.equal(r.status,403);
 assert.deepEqual(await r.json(),{success:false,error:"FORBIDDEN"});
});
