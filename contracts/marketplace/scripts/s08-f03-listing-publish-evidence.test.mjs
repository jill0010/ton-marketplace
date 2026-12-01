import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyF03PublishPostflight} from './s08-f03-listing-publish-evidence.mjs';
const good=()=>({
 networkGlobalId:-3, productId:'1',queryId:'20261201',
 product:{id:'1',queryId:'20261201',escrowId:'1',status:'1',seller:'0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c',
 nftItem:'0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764',
 collection:'0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc',
 itemIndex:'1',kind:'3',priceNanoton:'10000000'},
 escrow:{escrowId:'1',recordEscrowId:'1',productId:'1',queryId:'20261201',status:'0',seller:'0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c',
 nftItem:'0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764',
 collection:'0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc',
 itemIndex:'1',kind:'3'},
 nft:{owner:'0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c'},
 assetProductId:'1',assetEscrowId:'1',nextProductId:'2',nextQueryId:'20261202',nextOrderId:'1'
});
test('all matching publish/escrow reservation fields confirm postflight but NOT transfer authorization',()=>{
 const out=verifyF03PublishPostflight(good());
 assert.equal(out.reservationVerified,true);
 assert.equal(out.transferAuthorized,false);
});
test('reject mismatched product escrow assignment, query, seller and collection',()=>{
 for(const [scope,field,value] of [['product','escrowId','2'],['escrow','queryId','20261202'],['product','seller','0:0000000000000000000000000000000000000000000000000000000000000000'],['escrow','collection','0:0000000000000000000000000000000000000000000000000000000000000000'],['product','priceNanoton','10000001'],['escrow','status','1']]){
  const x=good();x[scope][field]=value;assert.throws(()=>verifyF03PublishPostflight(x),scope+'.'+field);
 }
});
test('reject transfer before custody check, duplicated asset mapping, wrong counter and network',()=>{
 for(const [scope,field,value] of [['nft','owner','0:0000000000000000000000000000000000000000000000000000000000000000'],['','assetProductId','2'],['','nextProductId','3'],['','networkGlobalId',-239]]){
  const x=good();if(scope)x[scope][field]=value;else x[field]=value;assert.throws(()=>verifyF03PublishPostflight(x),field);
 }
});
test('does not interpret partial or missing records as verification',()=>{
 const x=good();delete x.escrow.recordEscrowId;assert.throws(()=>verifyF03PublishPostflight(x));
 assert.throws(()=>verifyF03PublishPostflight({networkGlobalId:-3,productId:'1',queryId:'20261201',product:{status:'1'},escrow:{escrowId:'1'}}));
});
