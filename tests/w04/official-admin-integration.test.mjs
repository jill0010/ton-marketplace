import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialAdminRuntime,createOfficialReviewRepository} from "../../supabase/functions/_shared/w04-official-admin-runtime.mjs";
const key="ton:nft:0:"+"1".repeat(64),bot="telegram:user:123456",id="11111111-1111-4111-8111-111111111111";
const media="sha256_"+"2".repeat(64),png="iVBORw0KGgoAAAAA",url="https://fixture.invalid/functions/v1/w04-official-product-admin";
const auth={getUser:async()=>({data:{user:{id,is_anonymous:false}}}),getClaims:async()=>({data:{claims:{sub:id,session_id:id,aal:"aal2",role:"authenticated",exp:Math.floor(Date.now()/1000)+60,is_anonymous:false}}})};
const adminReq=(action,items,origin="https://admin.fixture.invalid",target=url)=>new Request(target,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer synthetic",origin},body:JSON.stringify({action,items})});
function fixture({principal=true,denied=false,badAck=false,commit="COMMIT",enabled=true}={}){
 const calls=[],releases=[];
 const pool={connect:async()=>({query:async(sql,p=[])=>{
  calls.push([sql,p]);
  if(sql.includes("FROM pg_catalog.pg_roles"))return {rows:[{value:principal}]};
  if(sql.includes(".authorize()"))return {rows:[{value:!denied}]};
  if(sql.includes(".request_admission_batch"))return {rows:[{value:JSON.parse(p[0]).map(x=>({...x,submitted:true,...(badAck?{ownerSubject:"private"}:{})}))}]};
  if(sql.includes(".read_admission_batch"))return {rows:[{value:p[0].map(assetKey=>({assetKey,kind:assetKey===bot?"bot":"username",state:assetKey===bot?"bot_hold":"verified",media:assetKey===bot?[]:[{mediaRef:media,contentType:"image/png",state:"approved"}]}))}]};
  if(sql.includes(".submit_media"))return {rows:[{value:{assetKey:p[0],mediaRef:media,submitted:true}}]};
  if(sql.includes(".approve_admission"))return {rows:[{value:{assetKey:key,grantId:id,state:"approved",...(badAck?{extra:true}:{})}}]};
  if(sql.includes(".read_review_status"))return {rows:[{value:{assetKey:key,kind:"username",scope:{grantId:id},revoked:false,media:[]}}]};
  if(sql.includes(".read_media_for_review"))return {rows:[{value:{assetKey:key,mediaRef:media,contentType:"image/png",contentBase64:png}}]};
  if(sql.includes(".approve_media"))return {rows:[{value:{assetKey:key,mediaRef:media,state:"approved"}}]};
  if(sql.includes(".revoke_"))return {rows:[{value:true}]};
  if(sql==="COMMIT")return {command:commit};return {};
 },release:v=>releases.push(v)})};
 return {calls,releases,run:createOfficialAdminRuntime({enabled,pool,auth,allowedOrigins:["https://admin.fixture.invalid"]}),review:createOfficialReviewRepository({pool})};
}
test("dormant-by-default dedicated route, no legacy fallback or disallowed origin",async()=>{
 const disabled=fixture({enabled:false});assert.equal((await disabled.run(adminReq("read_admission",[{assetKey:key}]))).status,503);assert.equal(disabled.calls.length,0);
 const f=fixture();assert.equal((await f.run(adminReq("read_admission",[{assetKey:key}],"https://admin.fixture.invalid","https://fixture.invalid/admin-product-management"))).status,404);
 assert.equal((await f.run(adminReq("read_admission",[{assetKey:key}],"https://wrong.invalid"))).status,403);assert.equal(f.calls.length,0);
});
test("admin proposal batch with Bot isolated; sanitized status and actual media parameters",async()=>{
 const f=fixture();
 const items=[{assetKey:key,kind:"username"},{assetKey:bot,kind:"bot"}];
 const r=await f.run(adminReq("request_admission",items));assert.equal(r.status,200);assert.deepEqual((await r.json()).items,items.map(x=>({...x,submitted:true})));
 const read=await f.run(adminReq("read_admission",items.map(x=>({assetKey:x.assetKey}))));
 assert.deepEqual((await read.json()).items.map(x=>x.state),["verified","bot_hold"]);
 const submitted=await f.run(adminReq("submit_media",[{assetKey:key,contentType:"image/png",contentBase64:png}]));
 assert.deepEqual(await submitted.json(),{success:true,items:[{assetKey:key,mediaRef:media,submitted:true}]});
 assert.deepEqual(f.calls.find(([q])=>q.includes(".submit_media"))[1],[key,"image/png",png]);
 assert.equal(f.calls.at(-1)[0],"COMMIT");
});
test("HTTP cannot approve, attest, revoke, inject owner/URL/role or bypass native authorization",async()=>{
 const f=fixture();
 for(const [action,items] of [
  ["approve_admission",[{assetKey:key}]],["approve_media",[{assetKey:key}]],["record_ownership",[{assetKey:key}]],
  ["request_admission",[{assetKey:key,kind:"username",ownerSubject:"private"}]],
  ["request_admission",[{assetKey:key,kind:"channel"}]],["submit_media",[{assetKey:key,contentType:"image/png",contentBase64:"https://fixture.invalid"}]],
  ["submit_media",[{assetKey:key,contentType:"image/svg+xml",contentBase64:png}]],["submit_media",[{assetKey:key,contentType:"image/png",contentBase64:png,mediaRef:media}]]
 ])assert.equal((await f.run(adminReq(action,items))).status,400);
 assert.equal(f.calls.length,0);
 for(const opts of [{principal:false},{denied:true},{badAck:true},{commit:"ROLLBACK"}]){
  const g=fixture(opts),r=await g.run(adminReq("request_admission",[{assetKey:key,kind:"username"}]));
  assert.notEqual(r.status,200);assert.ok(g.calls.filter(([q])=>q==="COMMIT").length<=1);
 }
});
const decision={assetKey:key,kind:"username",publicHandle:null,ownerSubject:"0:"+"3".repeat(64),collectionAddress:"0:"+"4".repeat(64),identifier:"testname",ownerReviewRef:"owner_review",saleReviewRef:"sale_review",expiresAt:"2099-01-01T00:00:00Z"};
test("private reviewer uses separate role and exact approved artifact, not public handler",async()=>{
 const f=fixture();
 assert.deepEqual(await f.review.approveAdmission(decision),{assetKey:key,grantId:id,state:"approved"});
 assert.equal((await f.review.readStatus(key)).scope.grantId,id);
 assert.equal((await f.review.readMedia(key,media)).contentBase64,png);
 assert.deepEqual(await f.review.approveMedia(key,media,id,"media_review","2098-01-01T00:00:00Z"),{assetKey:key,mediaRef:media,state:"approved"});
 assert.equal(await f.review.revokeAdmission(key,id,"revoke_right"),true);
 assert.equal(await f.review.revokeMedia(key,media,"revoke_media"),true);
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
