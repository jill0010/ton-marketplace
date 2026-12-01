import test from 'node:test';
import assert from 'node:assert/strict';
import {Address,beginCell,Dictionary,Cell} from '@ton/core';
import {inspectF03CollectionData} from './s08-f03-listing-step-evidence.mjs';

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
