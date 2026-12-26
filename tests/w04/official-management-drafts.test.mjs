import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfficialProductAdminHandler} from '../../supabase/functions/_shared/w04-official-product-handler.mjs';
const projectUrl="https://abcdefghijklmnopqrst.supabase.co";
const key='ton:nft:0:'+'a'.repeat(64),peer='telegram:chat:-190002',bot='telegram:user:190003';
const actor='11111111-1111-4111-8111-111111111111',sid='22222222-2222-4222-8222-222222222222';
const metadata={description:'management fixture',price:{mode:'anchored_usdt',amount:'12.345678'}};
const origin='https://admin.fixture.invalid';
const draft=(assetKey=key,expectedVersion=0)=>({assetKey,kind:assetKey===key?'username':assetKey===peer?'group':'bot',expectedVersion,metadata});
const req=(action,items)=>new Request('https://fixture.invalid',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer synthetic',origin},body:JSON.stringify({action,items})});
const draftRow=(assetKey=key,version=1)=>({assetKey,version,state:'draft',productId:null,metadata:{kind:assetKey===key?'username':'group',name:'@fixture_name',description:'management fixture',priceMode:'anchored_usdt',priceUnits:'12345678',productMetadata:{}}});
const missing=assetKey=>({assetKey,version:null,state:'missing',productId:null,metadata:null});
const productRow=(assetKey=key,version=4,state='listed')=>({assetKey,version,state,productId:sid,product:{id:sid,type:assetKey===key?'username':'group',name:'@fixture_name',description:'fixture',productMetadata:{},priceMode:'anchored_usdt',priceUnits:'12345678',currency:'GRAM',deliveryMode:'manual',checkoutEnabled:false}});
const managementRow=(assetKey=key,version=4,state='listed')=>({assetKey,version,state,kind:assetKey===key?'username':'group',productId:sid,name:'@fixture_name',description:'fixture',priceMode:'anchored_usdt',priceUnits:'12345678',productMetadata:{},checkoutEnabled:false});
function fixture({readRows,ack,publishedRows,page,changeAck,deny=false,principal=true,prepareUpload,preparePublished,commit='COMMIT',claimPatch={}}={}){
 const calls=[],released=[],auth={getUser:async()=>({data:{user:{id:actor,is_anonymous:false}}}),getClaims:async()=>({data:{claims:{iss:projectUrl+"/auth/v1",aud:"authenticated",amr:[{method:"totp",timestamp:Math.floor(Date.now()/1000)}],sub:actor,session_id:sid,role:'authenticated',aal:'aal2',is_anonymous:false,exp:Math.floor(Date.now()/1000)+300,...claimPatch}}})};
 const db={async query(sql,params=[]){
  calls.push([sql,params]);
  if(sql.includes('FROM pg_catalog.pg_roles'))return {rows:[{value:principal}]};
  if(sql.includes('.authorize()'))return {rows:[{value:!deny}]};
  if(sql.includes('.read_admin_drafts'))return {rows:[{value:readRows??params[0].map(missing)}]};
  if(sql.includes('.save_admin_drafts'))return {rows:[{value:ack??JSON.parse(params[0]).map(x=>({assetKey:x.assetKey,version:x.expectedVersion+1,state:'draft'}))}]};
  if(sql.includes('.read_publication_batch'))return {rows:[{value:typeof publishedRows==='function'?publishedRows(params[0]):publishedRows??params[0].map(k=>productRow(k,5))}]};
  if(sql.includes('.list_admin_products'))return {rows:[{value:page??{items:[managementRow()],nextCursor:null}}]};
  if(sql.includes('.change_published_listing')){
    const x=JSON.parse(params[0]);return {rows:[{value:changeAck??{assetKey:x.assetKey,productId:sid,version:x.expectedVersion+1,state:x.operation==='delist'?'delisted':'listed',priceMode:x.priceMode??'anchored_usdt',priceUnits:x.priceUnits??'12345678'}}]};
  }
  if(sql.includes('.publish_admin_drafts'))return {rows:[{value:ack??JSON.parse(params[0]).map(x=>({assetKey:x.assetKey,productId:sid,version:x.expectedVersion+2,state:'listed'}))}]};
  if(sql==='COMMIT')return {command:typeof commit==='function'?commit(calls):commit};
  return {rows:[]};
 },release(discard){released.push(discard);}};
 const handler=createOfficialProductAdminHandler({auth,projectUrl,pool:{connect:async()=>db},allowedOrigins:[origin],prepareUpload,preparePublished});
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
 const r=await f.handler(req('read_drafts',[{assetKey:key},{assetKey:peer}]));assert.equal(r.status,200);const published=(await r.json()).items[1];assert.equal(published.productId,sid);assert.equal(published.version,5);assert.equal(called,0);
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

test('management keyset list uses one parameterized authorized SQL call and safe envelope',async()=>{
 const f=fixture({page:{items:[managementRow()],nextCursor:key}});
 const r=await f.handler(req('list_admin_products',[{afterKey:null,pageSize:1}]));
 assert.equal(r.status,200);assert.deepEqual((await r.json()).items,[{items:[managementRow()],nextCursor:key}]);
 assert.deepEqual(f.calls.find(([q])=>q.includes('.list_admin_products'))[1],[null,1]);
 assert.equal(f.calls.at(-1)[0],'COMMIT');
 for(const page of [{items:[{...managementRow(),grantId:'private'}],nextCursor:null},{items:[{...managementRow(),checkoutEnabled:true}],nextCursor:null},{items:[managementRow()],nextCursor:peer}]){
  const g=fixture({page});assert.equal((await g.handler(req('list_admin_products',[{afterKey:null,pageSize:1}]))).status,503);assert.equal(g.calls.at(-1)[0],'ROLLBACK');
 }
});
test('reprice exact decimal, stable identity, CAS ACK and no-op rejection',async()=>{
 const item={assetKey:key,expectedVersion:5,operation:'reprice',price:{mode:'fixed_gram',amount:'1.000000001'}};
 const f=fixture();let r=await f.handler(req('change_published_listing',[item]));
 assert.equal(r.status,200);assert.deepEqual((await r.json()).items,[{assetKey:key,productId:sid,version:6,state:'listed',priceMode:'fixed_gram',priceUnits:'1000000001'}]);
 const query=f.calls.find(([q])=>q.includes('.change_published_listing'));assert.deepEqual(JSON.parse(query[1][0]),{assetKey:key,expectedVersion:5,operation:'reprice',priceMode:'fixed_gram',priceUnits:'1000000001'});
 for(const bad of [{...item,expectedVersion:4},{...item,price:{mode:'anchored_usdt',amount:'12.345678'}}]){
  const g=fixture();assert.equal((await g.handler(req('change_published_listing',[bad]))).status,409);assert.ok(!g.calls.some(([q])=>q.includes('.change_published_listing')));
 }
 const h=fixture({changeAck:{assetKey:key,productId:actor,version:6,state:'listed',priceMode:'fixed_gram',priceUnits:'1000000001'}});
 assert.equal((await h.handler(req('change_published_listing',[item]))).status,503);assert.equal(h.calls.at(-1)[0],'ROLLBACK');
});
test('delist remains allowed for unavailable published item, no provider; deny root and injected authority',async()=>{
 let proof=0;const f=fixture({publishedRows:[productRow(key,5,'unavailable')],prepareUpload:async()=>{proof++;return true}});
 const item={assetKey:key,expectedVersion:5,operation:'delist'};
 const r=await f.handler(req('change_published_listing',[item]));assert.equal(r.status,200);assert.equal((await r.json()).items[0].state,'delisted');assert.equal(proof,0);
 for(const x of [{...item,grantId:sid},{...item,operation:'renew',grantId:sid},{...item,operation:'relist',proof:{}}]){
  const g=fixture();assert.equal((await g.handler(req('change_published_listing',[x]))).status,400);assert.equal(g.calls.length,0);
 }
 const denied=fixture({deny:true});assert.equal((await denied.handler(req('change_published_listing',[item]))).status,403);assert.ok(!denied.calls.some(([q])=>q.includes('.change_published_listing')));
 const botHold=fixture();assert.equal((await botHold.handler(req('change_published_listing',[{...item,assetKey:bot}]))).status,409);assert.equal(botHold.calls.length,0);
});
test('published draft reconciliation rejects a different immutable product id, never returns stale CAS token',async()=>{
 const f=fixture({readRows:[{assetKey:key,version:4,state:'published',productId:actor,metadata:null}],publishedRows:[productRow(key,5)]});
 const r=await f.handler(req('read_drafts',[{assetKey:key}]));assert.equal(r.status,503);assert.equal(f.calls.at(-1)[0],'ROLLBACK');
});


test('renew/relist native root preflight, released lease, proof and exact final CAS ACK',async()=>{
 for(const [operation,prestate,ackstate] of [['renew','unavailable','listed'],['renew','unavailable','delisted'],['relist','unavailable','listed']]){
  const item={assetKey:key,expectedVersion:5,operation};let f,seen=0;
  f=fixture({publishedRows:[productRow(key,5,prestate)],changeAck:{assetKey:key,productId:sid,version:6,state:ackstate,priceMode:'anchored_usdt',priceUnits:'12345678'},
   preparePublished:async value=>{seen++;assert.deepEqual(value,item);assert.ok(Object.isFrozen(value));assert.equal(f.calls.at(-1)[0],'COMMIT');assert.deepEqual(f.released,[false]);return true}});
  const r=await f.handler(req('change_published_listing',[item]));assert.equal(r.status,200);
  assert.equal((await r.json()).items[0].state,ackstate);
  assert.equal(seen,1);assert.equal(f.calls.filter(([q])=>q==='COMMIT').length,2);
  assert.deepEqual(JSON.parse(f.calls.find(([q])=>q.includes('.change_published_listing'))[1][0]),item);
 }
});
test('renew/relist cannot bypass native root, stale version, proof, exact input or missing callback',async()=>{
 const item={assetKey:key,expectedVersion:5,operation:'renew'};
 for(const opts of [{deny:true},{principal:false},{claimPatch:{aal:'aal1'}},{publishedRows:[productRow(key,4)]}]){
  let proof=0;const f=fixture({...opts,preparePublished:async()=>{proof++;return true}});
  assert.notEqual((await f.handler(req('change_published_listing',[item]))).status,200);
  assert.equal(proof,0);assert.ok(!f.calls.some(([q])=>q.includes('.change_published_listing')));
 }
 for(const preparePublished of [undefined,async()=>false,async()=>{throw Error('provider private error')}]) {
  const f=fixture({preparePublished});const r=await f.handler(req('change_published_listing',[item]));
  assert.equal(r.status,409);assert.equal((await r.json()).error,'OWNERSHIP_OR_SALE_RIGHT_HOLD');
  assert.ok(!f.calls.some(([q])=>q.includes('.change_published_listing')));
 }
 for(const extra of [{expiresAt:'2099-01-01'},{price:{mode:'fixed_gram',amount:'1'}},{ownerSubject:'forged'},{proof:true}]){
  const f=fixture();assert.equal((await f.handler(req('change_published_listing',[{...item,...extra}]))).status,400);assert.equal(f.calls.length,0);
 }
 const g=fixture({preparePublished:async()=>assert.fail('listed relist cannot request proof')});
 assert.equal((await g.handler(req('change_published_listing',[{...item,operation:'relist'}]))).status,409);
});
test('state/version/identity rechecked after proof; incorrect ACK or unknown commit no retry',async()=>{
 const item={assetKey:key,expectedVersion:5,operation:'renew'};
 for(const next of [productRow(key,6),{...productRow(key,5),productId:actor,product:{...productRow().product,id:actor}}]){
  let n=0;const f=fixture({publishedRows:()=>[++n===1?productRow(key,5,'unavailable'):next],preparePublished:async()=>true});
  assert.equal((await f.handler(req('change_published_listing',[item]))).status,409);assert.ok(!f.calls.some(([q])=>q.includes('.change_published_listing')));
 }
 const f=fixture({preparePublished:async()=>true,changeAck:{assetKey:key,productId:sid,version:6,state:'listed',priceMode:'anchored_usdt',priceUnits:'9000000'}});
 assert.equal((await f.handler(req('change_published_listing',[item]))).status,503);assert.equal(f.calls.at(-1)[0],'ROLLBACK');
 const g=fixture({preparePublished:async()=>true,commit:calls=>calls.filter(([q])=>q==='COMMIT').length===1?'COMMIT':'ROLLBACK'});
 const r=await g.handler(req('change_published_listing',[item]));assert.equal(r.status,503);assert.equal((await r.json()).error,'COMMIT_UNKNOWN_HOLD');
 assert.equal(g.calls.filter(([q])=>q.includes('.change_published_listing')).length,1);assert.deepEqual(g.released,[false,true]);
});
test('reprice refresh permits stale proof while final state must be available; delist never calls provider',async()=>{
 const item={assetKey:key,expectedVersion:5,operation:'reprice',price:{mode:'fixed_gram',amount:'1'}};
 let reads=0;const f=fixture({publishedRows:()=>[productRow(key,5,++reads===1?'unavailable':'listed')],preparePublished:async x=>{
  assert.deepEqual(x,{assetKey:key,expectedVersion:5,operation:'reprice'});return true}});
 assert.equal((await f.handler(req('change_published_listing',[item]))).status,200);
 const g=fixture({publishedRows:[productRow(key,5,'unavailable')],preparePublished:async()=>true});
 assert.equal((await g.handler(req('change_published_listing',[item]))).status,409);
 const h=fixture({preparePublished:async()=>assert.fail('delist cannot need a sale grant'),publishedRows:[productRow(key,5,'unavailable')]});
 assert.equal((await h.handler(req('change_published_listing',[{assetKey:key,expectedVersion:5,operation:'delist'}]))).status,200);
});
