import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeLifecyclePrice,planListingLifecycle,reviseOfficialListingsAtomically} from '../../supabase/functions/_shared/w04-official-listing-lifecycle.mjs';

const at=1000000;
const key=n=>'ton:nft:0:'+String(n).repeat(64);
function fixture(n=1){
 const assetKey=key(n),productId='11111111-1111-4111-8111-11111111111'+n;
 return {current:{assetKey,productId,kind:'username',version:4,state:'listed',priceMode:'fixed_gram',priceUnits:'1000000000',grantRef:'grant1',proofRef:'proof1',validUntil:at+100,revoked:false,checkoutEnabled:false},evidence:{assetKey,kind:'username',grantRef:'grant1',proofRef:'proof1',grantExpiresAt:at+500,proofExpiresAt:at+100,observedAt:at-10,revoked:false,approved:true,identityMatches:true},stock:{state:'reserved',assetKey,productId},purchaseFence:{newPurchaseAllowed:false,paidSnapshotsPreserved:true}};
}
const cmd=(s,action,extra={})=>({action,assetKey:s.current.assetKey,expectedVersion:s.current.version,...extra});
const price={mode:'anchored_usdt',amount:'12.345678'};
test('repricing keeps stable identity and previous revision, exact micro/nano units and checkout HOLD',()=>{
 const s=fixture(),old=structuredClone(s);
 const r=planListingLifecycle(cmd(s,'reprice',{price}),s,at);
 assert.deepEqual(s,old);
 assert.deepEqual(r.revision,{...s.current,version:5,priceMode:'anchored_usdt',priceUnits:'12345678'});
 assert.equal(r.retainReservation,true);assert.equal(r.checkoutEnabled,false);
 assert.deepEqual(normalizeLifecyclePrice({mode:'fixed_gram',amount:'0.000000001'}),{priceMode:'fixed_gram',priceUnits:'1'});
 assert.equal(normalizeLifecyclePrice({mode:'fixed_gram',amount:'1000000000'}).priceUnits,'1000000000000000000');
 assert.equal(normalizeLifecyclePrice({mode:'anchored_usdt',amount:'1000000000'}).priceUnits,'1000000000000000');
});
test('rejects floats, excess precision, zero, negatives, leading-zero, exponent, over-limit and additional data',()=>{
 for(const amount of [0,1.2,'0','-1','01','1e3','1.0000001','1000000000.000001','1000000001','1 ','1;DROP','NaN','Infinity','',null]){
  assert.throws(()=>normalizeLifecyclePrice({mode:'anchored_usdt',amount}),/LIFECYCLE_HOLD/);
 }
 for(const p of [{mode:'usd',amount:'1'},{mode:'anchored_usdt',amount:'1',wallet:'x'},{mode:'fixed_gram',amount:'0.0000000001'}])
  assert.throws(()=>normalizeLifecyclePrice(p),/LIFECYCLE_HOLD/);
});
test('rejects wrong version, duplicate price, bot, identity mismatch, payment/stock gate and invalid current data',()=>{
 for(const mutate of [
   (s,c)=>c.expectedVersion=3,(s,c)=>c.assetKey=key(2),(s,c)=>c.price={mode:'fixed_gram',amount:'1'},
   s=>s.current.kind='bot',s=>s.current.kind='channel',s=>s.current.state='sold',
   s=>s.current.state='delisted',s=>s.stock.state='sold',s=>s.stock.productId='other',s=>s.purchaseFence.newPurchaseAllowed=true,
   s=>s.purchaseFence.paidSnapshotsPreserved=false,s=>s.current.checkoutEnabled=true,s=>s.current.grantRef=null,
   s=>s.evidence.identityMatches=false,s=>s.evidence.revoked=true,s=>s.evidence.approved=false,s=>s.evidence.proofRef='new',
   s=>s.evidence.observedAt=at-300,s=>s.evidence.proofExpiresAt=at,s=>s.evidence.kind='gift',
   s=>s.current.validUntil=at,s=>s.current.priceUnits='0',(s,c)=>c.productId='other']){
  const s=fixture(),c=cmd(s,'reprice',{price});mutate(s,c);assert.throws(()=>planListingLifecycle(c,s,at));
 }
});
function renewed(s){
 s.evidence={...s.evidence,grantRef:'grant2',proofRef:'proof2',observedAt:at,grantExpiresAt:at+500,proofExpiresAt:at+250};return s;
}
test('renewal needs separately renewed grant/proof and no caller-set duration; delisted is not eligible',()=>{
 const s=renewed(fixture());s.current.state='unavailable';s.current.validUntil=at-10;
 const r=planListingLifecycle(cmd(s,'renew'),s,at);
 assert.equal(r.revision.state,'listed');assert.equal(r.revision.version,5);
 assert.equal(r.revision.grantRef,'grant2');assert.equal(r.revision.proofRef,'proof2');
 assert.equal(r.revision.validUntil,at+250);assert.equal(r.revision.priceUnits,s.current.priceUnits);
 for(const mutate of [s=>s.current.revoked=true,s=>s.evidence.grantRef=s.current.grantRef,s=>s.evidence.proofRef=s.current.proofRef,s=>s.evidence.grantRef=null,s=>s.evidence.revoked=true,s=>s.evidence.approved=false,s=>s.evidence.assetKey=key(2),s=>s.evidence.observedAt=at-300,s=>s.evidence.proofExpiresAt=at+301,s=>s.evidence.proofExpiresAt=at+100,s=>s.current.state='delisted']){
  const s=renewed(fixture());mutate(s);assert.throws(()=>planListingLifecycle(cmd(s,'renew'),s,at));
 }
 assert.throws(()=>planListingLifecycle(cmd(s,'renew',{days:30}),s,at));
});
test('delist closes a stale/revoked listing without releasing reserved stock or rewriting history',()=>{
 const s=fixture();s.current.state='unavailable';s.current.validUntil=at-10;s.evidence.revoked=true;s.current.revoked=true;
 const old=structuredClone(s),r=planListingLifecycle(cmd(s,'delist'),s,at);
 assert.deepEqual(s,old);assert.equal(r.revision.state,'delisted');assert.equal(r.revision.version,5);
 assert.equal(r.retainReservation,true);assert.equal(r.revision.grantRef,s.current.grantRef);
 s.current={...r.revision};assert.throws(()=>planListingLifecycle(cmd(s,'renew'),s,at));
});
function repo(snapshots,{authorization=[true,true],badAck=false}={}){
 const history=[],calls=[];
 return {history,calls,async withListingLifecycleTransaction(cb){
  calls.push('begin');let pending=[];
  const result=await cb({authorizeOfficialDraftSave:async()=>{calls.push('root');return authorization.shift()},
   readLockedOfficialListingLifecycle:async keys=>{calls.push(keys);return keys.map(k=>snapshots.find(s=>s.current.assetKey===k))},
   compareAndAppendOfficialListingRevisions:async plans=>{calls.push('append');pending=plans;return plans.map((p,i)=>({assetKey:p.assetKey,productId:p.revision.productId,version:badAck&&i===0?99:p.revision.version,state:p.revision.state,checkoutEnabled:false}))}});
  history.push(...pending);calls.push('commit');return result;
 }};
}
test('transaction port sorts locks and validates exact append acknowledgement before commit',async()=>{
 const a=fixture(1),b=fixture(2),r=repo([a,b]);
 const res=await reviseOfficialListingsAtomically([cmd(b,'delist'),cmd(a,'reprice',{price})],r,()=>at);
 assert.deepEqual(r.calls,['begin','root',[key(1),key(2)],'append','root','commit']);
 assert.equal(r.history.length,2);assert.equal(res[0].version,5);assert.equal(res[1].state,'delisted');
});
test('transaction port fails closed for unauthorized, duplicate, late invalid, failed CAS and revoked root',async()=>{
 const a=fixture(1),b=fixture(2),commands=[cmd(a,'reprice',{price}),cmd(b,'delist')];
 for(const [r,c] of [[repo([a,b],{authorization:[false]}),commands],[repo([a,b],{authorization:[true,false]}),commands],[repo([a,b],{badAck:true}),commands],[repo([a,b]),[commands[0],{...commands[1],expectedVersion:3}]],[repo([a,b]),[commands[0],commands[0]]]]){
  await assert.rejects(()=>reviseOfficialListingsAtomically(c,r,()=>at));
  assert.equal(r.history.length,0);assert.ok(!r.calls.includes('commit'));
 }
});
