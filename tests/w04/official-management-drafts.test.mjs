import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficialProductAdminHandler} from '../../supabase/functions/_shared/w04-official-product-handler.mjs';
const key='ton:nft:0:'+'a'.repeat(64),peer='telegram:chat:-190002',bot='telegram:user:190003';
const actor='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222';
const metadata={description:'management fixture',price:{mode:'anchored_usdt',amount:'12.345678'}};
const origin='https://admin.fixture.invalid';
const draft=(assetKey=key,expectedVersion=0)=>({assetKey,kind:assetKey===key?'username':assetKey===peer?'group':'bot',expectedVersion,metadata});
const req=(action,items)=>new Request('https://fixture.invalid',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer synthetic',origin},body:JSON.stringify({action,items})});
const draftRow=(assetKey=key,version=1)=>({assetKey,version,state:'draft',productId:null,metadata:{kind:assetKey===key?'username':'group',name:'@fixture_name',description:'management fixture',priceMode:'anchored_usdt',priceUnits:'12345678',productMetadata:{}}});
const missing=assetKey=>({assetKey,version:null,state:'missing',productId:null,metadata:null});
function fixture({readRows,ack,deny=false,principal=true,prepareUpload,commit='COMMIT',claimPatch={}}={}){
 const calls=[],released=[],auth={getUser:async()=>({data:{user:{id:actor,is_anonymous:false}}}),getClaims:async()=>({data:{claims:{sub:actor,session_id:sid,role:'authenticated',aal:'aal2',is_anonymous:false,exp:Math.floor(Date.now()/1000)+300,...claimPatch}}})};
 const db={async query(sql,params=[]){
  calls.push([sql,params]);
  if(sql.includes('FROM pg_catalog.pg_roles'))return {rows:[{value:principal}]};
  if(sql.includes('.authorize()'))return {rows:[{value:!deny}]};
  if(sql.includes('.read_admin_drafts'))return {rows:[{value:readRows??params[0].map(missing)}]};
  if(sql.includes('.save_admin_drafts'))return {rows:[{value:ack??JSON.parse(params[0]).map(x=>({assetKey:x.assetKey,version:x.expectedVersion+1,state:'draft'}))}]};
  if(sql.includes('.publish_admin_drafts'))return {rows:[{value:ack??JSON.parse(params[0]).map(x=>({assetKey:x.assetKey,productId:sid,version:x.expectedVersion+2,state:'listed'}))}]};
  if(sql==='COMMIT')return {command:commit};
  return {rows:[]};
 },release(discard){released.push(discard);}};
 const handler=createOfficialProductAdminHandler({auth,pool:{connect:async()=>db},allowedOrigins:[origin],prepareUpload});
 return {handler,calls,released};
}
test('save draft exact DTO and normalized decimals, one narrow SQL mutation; no hold/publication',async()=>{
 const f=fixture(),r=await f.handler(req('save_drafts',[draft(),draft(peer,3)]));
 assert.equal(r.status,200);assert.deepEqual((await r.json()).items,[{assetKey:key,version:1,state:'draft'},{assetKey:peer,version:4,state:'draft'}]);
 const writes=f.calls.filter(([q])=>q.includes('.save_admin_drafts'));
 assert.equal(writes.length,1);const rows=JSON.parse(writes[0][1][0]);
 assert.equal(rows[0].metadata.priceUnits,'12345678');assert.equal(rows[1].expectedVersion,3);
 assert.ok(!f.calls.some(([q])=>q.includes('change_listing_hold')||q.includes('upload_and_publish_batch')||q.includes('.publish_batch')));
 assert.equal(f.calls.at(-1)[0],'COMMIT');
});
test('read draft, missing and published state conform, no provider or mutation',async()=>{
 let called=0;const f=fixture({readRows:[draftRow(),{assetKey:peer,version:4,state:'published',productId:sid,metadata:null}],prepareUpload:async()=>{called++;return true}});
 const r=await f.handler(req('read_drafts',[{assetKey:key},{assetKey:peer}]));assert.equal(r.status,200);assert.equal((await r.json()).items[1].productId,sid);assert.equal(called,0);
 assert.ok(!f.calls.some(([q])=>q.includes('.save_admin_drafts')||q.includes('.publish_admin_drafts')));
 assert.equal((await fixture().handler(req('read_drafts',[{assetKey:key}]))).status,200);
});
test('publish a persisted draft uses exact version+2 ACK, one atomic narrow call',async()=>{
 const f=fixture(),r=await f.handler(req('publish_listing',[{assetKey:key,expectedVersion:2}]));
 assert.equal(r.status,200);assert.deepEqual((await r.json()).items,[{assetKey:key,version:4,state:'listed',productId:sid}]);
 assert.equal(f.calls.filter(([q])=>q.includes('.publish_admin_drafts')).length,1);
 assert.ok(!f.calls.some(([q])=>q.includes('change_listing_hold')));
});
test('shape/authority injection, Bot HOLD, unsafe versions fail before database',async()=>{
 for(const [action,items,status] of [
  ['save_drafts',[{...draft(),actor}],400],['save_drafts',[{...draft(),expectedVersion:-1}],400],
  ['save_drafts',[{...draft(),metadata:{...metadata,name:'override'}}],400],['save_drafts',[draft(bot)],409],
  ['read_drafts',[{assetKey:bot}],409],['publish_listing',[{assetKey:key,expectedVersion:0}],400],
  ['publish_listing',[{assetKey:key,expectedVersion:Number.MAX_SAFE_INTEGER}],400],
  ['publish_listing',[{assetKey:key,expectedVersion:1,grantRef:'forged'}],400],
  ['save_drafts',[draft(),draft()],400],['read_drafts',[{assetKey:key,proof:true}],400]]){
  const f=fixture();assert.equal((await f.handler(req(action,items))).status,status);assert.equal(f.calls.length,0);
 }
});
test('provider proof after released authorized draft CAS preflight, rejected stale or occupied does not call provider',async()=>{
 let f,proof=0;
 f=fixture({readRows:[draftRow(key,2)],prepareUpload:async keys=>{proof++;assert.deepEqual(keys,[key]);assert.equal(f.calls.at(-1)[0],'COMMIT');assert.deepEqual(f.released,[false]);return true}});
 assert.equal((await f.handler(req('publish_listing',[{assetKey:key,expectedVersion:2}]))).status,200);
 assert.equal(proof,1);assert.equal(f.calls.filter(([q])=>q==='COMMIT').length,2);
 for(const opts of [{readRows:[draftRow(key,1)]},{readRows:[{assetKey:key,version:2,state:'published',productId:sid,metadata:null}]},{deny:true},{principal:false},{claimPatch:{aal:'aal1'}}]){
  let called=0;const g=fixture({...opts,prepareUpload:async()=>{called++;return true}});
  assert.notEqual((await g.handler(req('publish_listing',[{assetKey:key,expectedVersion:2}]))).status,200);
  assert.equal(called,0);assert.ok(!g.calls.some(([q])=>q.includes('.publish_admin_drafts')));
 }
 const g=fixture({readRows:[draftRow(key,2)],prepareUpload:async()=>false});
 assert.equal((await g.handler(req('publish_listing',[{assetKey:key,expectedVersion:2}]))).status,409);
 assert.ok(!g.calls.some(([q])=>q.includes('.publish_admin_drafts')));
});
test('mismatched ACK, private draft payload and unknown commit fail closed',async()=>{
 for(const ack of [[{assetKey:key,version:3,state:'listed',productId:sid}],[{assetKey:key,version:4,state:'listed',productId:sid,grant:'private'}],[]]){
  const f=fixture({ack});assert.equal((await f.handler(req('publish_listing',[{assetKey:key,expectedVersion:2}]))).status,503);
  assert.equal(f.calls.at(-1)[0],'ROLLBACK');
 }
 const r=fixture({readRows:[{...draftRow(),metadata:{...draftRow().metadata,ownerSubject:'private'}}]});
 assert.equal((await r.handler(req('read_drafts',[{assetKey:key}]))).status,503);assert.equal(r.calls.at(-1)[0],'ROLLBACK');
 const g=fixture({commit:'ROLLBACK'});assert.equal((await g.handler(req('save_drafts',[draft()]))).status,503);
 assert.equal(g.calls.filter(([q])=>q==='COMMIT').length,1);assert.deepEqual(g.released,[true]);
});
