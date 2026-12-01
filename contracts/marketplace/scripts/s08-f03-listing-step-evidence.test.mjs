import test from 'node:test';
import assert from 'node:assert/strict';
import {Address,beginCell,Dictionary,Cell} from '@ton/core';
import {inspectF03CollectionData,verifyF03CollectionStep,verifyF03CollectionPostflight} from './s08-f03-listing-step-evidence.mjs';

const OWNER=Address.parse('0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu');
const MARKET=Address.parse('kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM');
const COLLECTION='0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc';
const empty=()=>beginCell().endCell();
const make=(status=null,kind=null)=>{
 const statuses=Dictionary.empty(Dictionary.Keys.Address(),Dictionary.Values.Uint(8));
 const codes=Dictionary.empty(Dictionary.Keys.Address(),Dictionary.Values.Cell());
 if(status!==null)statuses.set(Address.parse(COLLECTION),status);
 if(kind!==null)codes.set(Address.parse(COLLECTION),beginCell().storeUint(kind,8).storeRef(beginCell().storeUint(123,32).endCell()).endCell());
 const col=beginCell().storeDict(statuses).storeDict(codes).endCell();
 const callbacks=beginCell().storeDict(Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()))
   .storeRef(empty()).storeRef(empty()).storeRef(col).endCell();
 const root=beginCell().storeAddress(OWNER).storeAddress(MARKET)
   .storeDict(Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell()))
   .storeDict(Dictionary.empty(Dictionary.Keys.Address(),Dictionary.Values.BigUint(64)))
   .storeUint(1,64).storeDict(Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.BigUint(64)))
   .storeRef(callbacks).endCell();
 return root.toBoc().toString('base64');
};
test('decodes absent collection with verified owner, marketplace and next escrow ID',()=>{
 const x=inspectF03CollectionData(make());assert.equal(x.status,null);assert.equal(x.itemKind,null);assert.equal(x.nextEscrowId,'1');assert.equal(x.schemaVerified,true);
});
test('decodes paused collection with configured exact item type',()=>{
 const x=inspectF03CollectionData(make(2,3));assert.equal(x.status,2);assert.equal(x.itemKind,3);assert.match(x.itemHash,/^[a-f0-9]{64}$/);
});
test('decodes enabled collection',()=>assert.equal(inspectF03CollectionData(make(1,3)).status,1));
test('rejects invalid data BOC',()=>assert.throws(()=>inspectF03CollectionData('invalid!')));
test('rejects root layout divergence',()=>assert.throws(()=>inspectF03CollectionData(empty().toBoc().toString('base64'))));
test('rejects wrong collection status encoding',()=>assert.throws(()=>inspectF03CollectionData(make(256,3))));

test('step 1 accepts only absent collection state',()=>{
 assert.equal(verifyF03CollectionStep(1,inspectF03CollectionData(make())).transactionAuthorized,false);
 assert.throws(()=>verifyF03CollectionStep(1,inspectF03CollectionData(make(2))));
});
test('step 2 accepts only paused collection without item code',()=>{
 const proof=inspectF03CollectionData(make(2));
 assert.equal(verifyF03CollectionStep(2,proof).collectionStateVerified,true);
 assert.throws(()=>verifyF03CollectionStep(2,inspectF03CollectionData(make())));
 assert.throws(()=>verifyF03CollectionStep(2,inspectF03CollectionData(make(2,3))));
});
test('step 3 and 4 reject wrong code hashes and out-of-order collection states',()=>{
 const paused=inspectF03CollectionData(make(2,3));
 const enabled=inspectF03CollectionData(make(1,3));
 assert.throws(()=>verifyF03CollectionStep(3,paused));
 assert.throws(()=>verifyF03CollectionStep(4,enabled));
 assert.throws(()=>verifyF03CollectionStep(4,paused));
});
test('rejects unknown or invalid escrow proof for all steps',()=>{
 for(const step of [1,2,3,4])assert.throws(()=>verifyF03CollectionStep(step,{schemaVerified:false,nextEscrowId:'1'}));
});

test('postflight step 1 requires an actually paused collection without code',()=>{
 const paused=inspectF03CollectionData(make(2));
 assert.equal(verifyF03CollectionPostflight(1,paused).postflightObserved,true);
 assert.throws(()=>verifyF03CollectionPostflight(1,inspectF03CollectionData(make())));
 assert.throws(()=>verifyF03CollectionPostflight(1,inspectF03CollectionData(make(2,3))));
});
test('postflight steps 2-3 refuse missing code or incompatible collection status',()=>{
 assert.throws(()=>verifyF03CollectionPostflight(2,inspectF03CollectionData(make(2))));
 assert.throws(()=>verifyF03CollectionPostflight(2,inspectF03CollectionData(make(2,3))));
 assert.throws(()=>verifyF03CollectionPostflight(3,inspectF03CollectionData(make(2))));
 assert.throws(()=>verifyF03CollectionPostflight(3,inspectF03CollectionData(make(1,3))));
});
test('postflight never interprets a preflight or wallet success as a chain proof',()=>{
 for(const step of [1,2,3]){
   assert.throws(()=>verifyF03CollectionPostflight(step,null));
   assert.throws(()=>verifyF03CollectionPostflight(step,{schemaVerified:true,nextEscrowId:'1',status:null,itemKind:null,itemHash:null}));
 }
});
