import test from "node:test";
import assert from "node:assert/strict";
import {buildOfficialUploadService,officialNativeConfig,prepareOfficialUploads,prepareOfficialPublished} from "../../supabase/functions/_shared/w04-official-upload-service.mjs";
const ref="abcdefghijklmnopqrst";
const env={W04_OFFICIAL_UPLOAD_ENABLED:"true",W04_TARGET_PROJECT_REF:ref,SUPABASE_URL:"https://"+ref+".supabase.co",W04_DB_HOST:"aws-0-eu-west-1.pooler.supabase.com",W04_DB_PORT:"5432",W04_DB_CA_PEM:"-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----",W04_UPLOAD_DB_PASSWORD:"synthetic-a",W04_PROOF_DB_PASSWORD:"synthetic-b",W04_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",W04_ADMIN_ALLOWED_ORIGINS:'["https://admin.fixture.invalid"]'};
const read=(o={})=>key=>({...env,...o})[key];
test("disabled runtime never reads credentials, constructs pool or triggers provider",async()=>{
 const reads=[];const r=buildOfficialUploadService({read:k=>{reads.push(k);return undefined},Pool:class{constructor(){assert.fail()}},composeAdmin:()=>assert.fail()});
 assert.deepEqual(reads,["W04_OFFICIAL_UPLOAD_ENABLED"]);assert.equal((await r()).status,503);
});
test("dedicated TLS pool strictly fixed role, project, session port and CA",()=>{
 const cfg=officialNativeConfig(read(),"upload");assert.equal(cfg.user,"w04_official_draft_backend."+ref);assert.equal(cfg.ssl.rejectUnauthorized,true);
 assert.equal(officialNativeConfig(read({W04_DB_HOST:"db."+ref+".supabase.co"}),"proof").user,"w04_official_proof_backend");
 for(const o of [{W04_DB_PORT:"6543"},{W04_DB_HOST:"other.invalid"},{W04_DB_CA_PEM:""},{SUPABASE_URL:"https://other.invalid"},{W04_UPLOAD_DB_PASSWORD:""},{W04_TARGET_PROJECT_REF:"bad"}])assert.throws(()=>officialNativeConfig(read(o),"upload"),/HOLD/);
});
test("explicit configuration wires distinct limited pools and only internal refresh",async()=>{
 const configs=[],keys=[];
 class Pool{constructor(cfg){configs.push(cfg)}on(){}}
 const handler=buildOfficialUploadService({read:read(),Pool,composeVerifier:({pool})=>{assert.ok(pool instanceof Pool);return{refreshForUpload:async k=>{keys.push(k);return{assetKey:k,verified:true}}}},composeAdmin:opts=>async()=>Response.json({ready:await opts.prepareUpload(["a","b"])})});
 assert.deepEqual(await (await handler()).json(),{ready:true});assert.deepEqual(keys,["a","b"]);
 assert.deepEqual(configs.map(x=>x.user),["w04_official_draft_backend."+ref,"w04_official_proof_backend."+ref]);
 assert.equal((await buildOfficialUploadService({read:read({W04_PROOF_DB_PASSWORD:"synthetic-a"}),Pool,composeAdmin:()=>assert.fail()})()).status,503);
});
test("bounded proof preparation fails closed without retry and no success for partial work",async()=>{
 let active=0,max=0;const seen=[];
 const prepare=prepareOfficialUploads(async key=>{seen.push(key);active++;max=Math.max(max,active);await Promise.resolve();active--;return {assetKey:key,verified:key!=="bad"}},{parallel:2});
 assert.equal(await prepare(["a","b","c","d"]),true);assert.ok(max<=2);
 seen.length=0;assert.equal(await prepare(["bad","a","b","c"]),false);assert.equal(seen.filter(k=>k==="bad").length,1);assert.ok(seen.length<4);
 assert.equal(await prepare(["a","a"]),false);
});


test("published callback uses existing proof pool with exact token and rejects uncertain results",async()=>{
 const configs=[],tokens=[];class Pool{constructor(cfg){configs.push(cfg)}on(){}}
 const item={assetKey:"ton:nft:0:"+"1".repeat(64),expectedVersion:3,operation:"renew"};
 const handler=buildOfficialUploadService({read:read(),Pool,composeVerifier:({pool})=>{
  assert.equal(pool instanceof Pool,true);return {refreshForUpload:async()=>assert.fail(),refreshForPublished:async x=>{tokens.push(x);return {...x,verified:true}}};
 },composeAdmin:opts=>async()=>Response.json({ready:await opts.preparePublished(item)})});
 assert.deepEqual(await (await handler()).json(),{ready:true});assert.deepEqual(tokens,[item]);
 assert.equal(configs.length,2);assert.ok(configs.every(x=>!x.user.includes("review")));
 for(const refresh of [async()=>{throw Error("provider error")},async()=>({...item,expectedVersion:2,verified:true}),async()=>({...item,verified:false})]){
  assert.equal(await prepareOfficialPublished(refresh)(item),false);
 }
 let time=0;assert.equal(await prepareOfficialPublished(async x=>{time=45001;return {...x,verified:true}},{now:()=>time})(item),false);
});
