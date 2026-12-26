import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialAdminRuntime,createOfficialReviewRepository} from "../../supabase/functions/_shared/w04-official-admin-runtime.mjs";
const projectUrl="https://abcdefghijklmnopqrst.supabase.co";
const key="ton:nft:0:"+"1".repeat(64),bot="telegram:user:123456",id="11111111-1111-4111-8111-111111111111";
const url="https://fixture.invalid/functions/v1/w04-official-product-admin";
const auth={getUser:async()=>({data:{user:{id,is_anonymous:false}}}),getClaims:async()=>({data:{claims:{iss:projectUrl+"/auth/v1",aud:"authenticated",amr:[{method:"totp",timestamp:Math.floor(Date.now()/1000)}],sub:id,session_id:id,aal:"aal2",role:"authenticated",exp:Math.floor(Date.now()/1000)+60,is_anonymous:false}}})};
const adminReq=(action,items,origin="https://admin.fixture.invalid",target=url)=>new Request(target,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer synthetic",origin},body:JSON.stringify({action,items})});
function fixture({principal=true,denied=false,badAck=false,commit="COMMIT",enabled=true}={}){
 const calls=[],releases=[];
 const pool={connect:async()=>({query:async(sql,p=[])=>{
  calls.push([sql,p]);
  if(sql.includes("FROM pg_catalog.pg_roles"))return {rows:[{value:principal}]};
  if(sql.includes(".authorize()"))return {rows:[{value:!denied}]};
  if(sql.includes(".upload_and_publish_batch"))return {rows:[{value:JSON.parse(p[0]).map(x=>({assetKey:x.assetKey,version:3,state:"listed",productId:id,...(badAck?{extra:true}:{})}))}]};
  if(sql.includes(".approve_admission")||sql.includes(".approve_published_sale_right"))return {rows:[{value:{assetKey:key,grantId:id,state:"approved",...(badAck?{extra:true}:{})}}]};
  if(sql.includes(".read_review_status"))return {rows:[{value:{assetKey:key,kind:"username",scope:{grantId:id},revoked:false}}]};
  if(sql.includes(".revoke_"))return {rows:[{value:true}]};
  if(sql==="COMMIT")return {command:commit};return {};
 },release:v=>releases.push(v)})};
 return {calls,releases,run:createOfficialAdminRuntime({enabled,pool,auth,projectUrl,allowedOrigins:["https://admin.fixture.invalid"]}),review:createOfficialReviewRepository({pool})};
}
test("dormant-by-default dedicated route, no legacy fallback or disallowed origin",async()=>{
 const disabled=fixture({enabled:false});assert.equal((await disabled.run(adminReq("read_listings",[{assetKey:key}]))).status,503);assert.equal(disabled.calls.length,0);
 const f=fixture();assert.equal((await f.run(adminReq("read_listings",[{assetKey:key}],"https://admin.fixture.invalid","https://fixture.invalid/admin-product-management"))).status,404);
 assert.equal((await f.run(adminReq("read_listings",[{assetKey:key}],"https://wrong.invalid"))).status,403);assert.equal(f.calls.length,0);
});
const item={assetKey:key,kind:"username",metadata:{description:"",price:{mode:"fixed_gram",amount:"1"}}};
test("dedicated route requests only atomic upload, no Bot or media fallback",async()=>{
 const f=fixture();
 const r=await f.run(adminReq("upload_products",[item]));assert.equal(r.status,200);assert.deepEqual((await r.json()).items,[{assetKey:key,version:3,state:"listed",productId:id}]);
 assert.equal(f.calls.filter(([q])=>q.includes(".upload_and_publish_batch")).length,1);
 assert.equal((await f.run(adminReq("upload_products",[item,{...item,assetKey:bot,kind:"bot"}]))).status,409);
 for(const action of ["request_admission","submit_media","save_drafts","reserve_listing","publish_listing","approve_admission","record_ownership"])
  assert.equal((await f.run(adminReq(action,[item]))).status,400);
 assert.equal(f.calls.filter(([q])=>q.includes(".upload_and_publish_batch")).length,1);
});
test("native authorization, malformed ACK and commit HOLD at router",async()=>{
 for(const opts of [{principal:false},{denied:true},{badAck:true},{commit:"ROLLBACK"}]){
  const g=fixture(opts),r=await g.run(adminReq("upload_products",[item]));
  assert.notEqual(r.status,200);assert.ok(g.calls.filter(([q])=>q==="COMMIT").length<=1);
 }
});
const decision={assetKey:key,kind:"username",publicHandle:null,ownerSubject:"0:"+"3".repeat(64),collectionAddress:"0:"+"4".repeat(64),identifier:"testname",ownerReviewRef:"owner_review",saleReviewRef:"sale_review",expiresAt:"2099-01-01T00:00:00Z"};
test("private reviewer uses separate role and exact approved artifact, not public handler",async()=>{
 const f=fixture();
 assert.deepEqual(await f.review.approveAdmission(decision),{assetKey:key,grantId:id,state:"approved"});
 assert.equal((await f.review.readStatus(key)).scope.grantId,id);
 assert.equal(await f.review.revokeAdmission(key,id,"revoke_right"),true);
 const principal=f.calls[1][0];assert.match(principal,/w04_official_review_backend/);assert.match(principal,/NOT pg_catalog.pg_has_role\(session_user,'w04_official_draft_caller'/);
 assert.ok(f.calls.some(([q])=>q==="SET LOCAL ROLE w04_official_review_caller"));
 assert.ok(!f.calls.some(([q])=>q.includes("set_config('request.jwt")));
});
test("review principal or malformed ACK fails closed; ambiguous COMMIT never retries",async()=>{
 for(const opts of [{principal:false},{badAck:true},{commit:"ROLLBACK"}]){
  const f=fixture(opts);
  await assert.rejects(f.review.approveAdmission(decision),/W04_REVIEW_.*HOLD/);
  assert.equal(f.calls.filter(([q])=>q==="COMMIT").length,opts.commit==="ROLLBACK"?1:0);
  assert.deepEqual(f.releases,[opts.commit==="ROLLBACK"]);
 }
 const f=fixture();
 assert.throws(()=>f.review.approveAdmission({...decision,kind:"bot"}),/HOLD/);
 assert.throws(()=>f.review.approveAdmission({...decision,ownerReviewRef:decision.saleReviewRef}),/HOLD/);
 assert.equal(f.calls.length,0);
});


test("published legal approval remains private reviewer-only and exact version/refs",async()=>{
 const d={assetKey:key,expectedVersion:7,ownerReviewRef:"new_owner",saleReviewRef:"new_sale",expiresAt:"2099-01-01T00:00:00Z"};
 const f=fixture();assert.deepEqual(await f.review.approvePublishedSaleRight(d),{assetKey:key,grantId:id,state:"approved"});
 assert.equal(await f.review.revokePublishedSaleRight(key,id,"revoked"),true);
 assert.deepEqual(JSON.parse(f.calls.find(([q])=>q.includes(".approve_published_sale_right"))[1][0]),d);
 for(const op of ["approve_published_sale_right","revoke_published_sale_right","published_operation_proof_scope","record_published_ownership"])
  assert.equal((await f.run(adminReq(op,[d]))).status,400);
 for(const invalid of [{...d,expectedVersion:0},{...d,expectedVersion:Number.MAX_SAFE_INTEGER},{...d,grantId:id},{...d,assetKey:bot},{...d,ownerReviewRef:d.saleReviewRef}]){
  assert.throws(()=>f.review.approvePublishedSaleRight(invalid),/HOLD/);
 }
 const denied=fixture({principal:false});await assert.rejects(denied.review.approvePublishedSaleRight(d),/HOLD/);
 assert.ok(!denied.calls.some(([q])=>q.includes(".approve_published_sale_right")));
 const unknown=fixture({commit:"ROLLBACK"});await assert.rejects(unknown.review.approvePublishedSaleRight(d),/COMMIT_UNKNOWN_HOLD/);
 assert.equal(unknown.calls.filter(([q])=>q.includes(".approve_published_sale_right")).length,1);
});
