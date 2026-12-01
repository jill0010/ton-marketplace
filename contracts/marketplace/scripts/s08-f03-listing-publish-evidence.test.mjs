import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyF03PublishPostflight,decodeF03ProductGetter,decodeF03EscrowRecordGetter,observeF03PublishPostflight} from './s08-f03-listing-publish-evidence.mjs';
import {Address,beginCell} from '@ton/core';
const good=()=>({
 networkGlobalId:-3, productId:'1',queryId:'20261201',
 product:{id:'1',queryId:'20261201',escrowId:'0',status:'1',seller:'0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c',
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

const num=n=>['num','0x'+BigInt(n).toString(16)];
const addr=s=>['cell',{bytes:beginCell().storeAddress(Address.parse(s)).endCell().toBoc().toString('base64')}];
const extr=()=>['cell',{bytes:beginCell().storeAddress(Address.parse(good().product.collection)).storeUint(1,256).storeUint(3,8).endCell().toBoc().toString('base64')}];
test('strictly decodes a full product getter tuple',()=>{
 const p=good().product;
 const fields=[num(1),addr(p.seller),addr(p.nftItem),num(10000000),num(1),num(20261201),num(0),num(1),num(100),extr()];
 const got=decodeF03ProductGetter([['tuple',{elements:fields}]]);
 assert.equal(got.priceNanoton,'10000000');
 assert.equal(got.collection,p.collection);
 assert.equal(got.queryId,'20261201');
 assert.equal(got.seller,p.seller);
});
test('strictly decodes a full Escrow record tuple',()=>{
 const p=good().escrow;
 const fields=[num(1),addr(p.nftItem),addr(p.seller),num(1),num(0),num(20261201),extr()];
 const got=decodeF03EscrowRecordGetter([['tuple',{elements:fields}]]);
 assert.equal(got.recordEscrowId,'1');assert.equal(got.productId,'1');assert.equal(got.itemIndex,'1');
});
test('rejects nullable, malformed, and truncated product or escrow tuples',()=>{
 for(const input of [[['null',null]],[['list',{elements:[]}]],[['tuple',{elements:[]}]]]){
  assert.throws(()=>decodeF03ProductGetter(input));
  assert.throws(()=>decodeF03EscrowRecordGetter(input));
 }
});

test('pending publish MUST keep Marketplace product.escrowId zero until NFT deposit acknowledgement',()=>{
 const x=good();assert.equal(x.product.escrowId,'0');
 assert.equal(verifyF03PublishPostflight(x).reservationVerified,true);
 x.product.escrowId=x.escrow.escrowId;
 assert.throws(()=>verifyF03PublishPostflight(x),/pending reservation/);
});

test('read-only complete synthetic TON Center RPC observation verifies exact pending reservation',async()=>{
 const p=good(),product=p.product,escrow=p.escrow;
 const productTuple=['tuple',{elements:[num(1),addr(product.seller),addr(product.nftItem),num(10000000),num(0),num(20261201),num(0),num(1),num(100),extr()]}];
 const escrowTuple=['tuple',{elements:[num(1),addr(escrow.nftItem),addr(escrow.seller),num(1),num(0),num(20261201),extr()]}];
 const values={
  productStatusV2:[num(1)],productQueryIdV2:[num(20261201)],
  productEscrowIdV2:[num(0)],escrowIdForQueryV2:[num(1)],
  nextProductIdV2:[num(2)],nextQueryIdV2:[num(20261202)],nextOrderIdV3:[num(1)],
  productV2:[productTuple],escrowRecordV2:[escrowTuple],
  assetProductIdV2:[num(1)],assetEscrowIdV2:[num(1)],
  get_nft_data:[num(-1),num(1),addr(product.collection),addr(product.seller),['null',null]],
 };
 const calls=[];
 const fetcher=async(_url,opts)=>{
  assert.equal(opts.method,'POST');assert.equal(opts.redirect,'error');
  const request=JSON.parse(opts.body),method=request.method;
  calls.push(method);assert.ok(values[method],method);
  return {ok:true,status:200,json:async()=>({ok:true,result:{exit_code:0,stack:values[method]}})};
 };
 const result=await observeF03PublishPostflight({fetcher,apiKey:''});
 assert.equal(result.reservationVerified,true);
 assert.equal(result.transferAuthorized,false);
 assert.equal(result.noTransactionSent,true);
 assert.deepEqual(calls.filter(x=>x==='productV2'),['productV2']);
});
test('read-only observation rejects missing escrow reservation before reading NFT custody',async()=>{
 const fetcher=async(_url,opts)=>{
  const method=JSON.parse(opts.body).method;
  const fields={productStatusV2:1,productQueryIdV2:20261201,productEscrowIdV2:0,escrowIdForQueryV2:0,nextProductIdV2:2,nextQueryIdV2:20261202,nextOrderIdV3:1};
  assert.ok(Object.hasOwn(fields,method));
  return {ok:true,status:200,json:async()=>({ok:true,result:{exit_code:0,stack:[num(fields[method])]}})};
 };
 await assert.rejects(observeF03PublishPostflight({fetcher,apiKey:''}),/Escrow reservation not created/);
});

test('accept exact live TON Center flattened Tolk product/escrow records with required marker',()=>{
 const p=good().product,e=good().escrow;
 const productFields=[num(1),addr(p.seller),addr(p.nftItem),num(10000000),num(0),num(20261201),num(0),num(1),num(100),extr(),num(0x87)];
 const escrowFields=[num(1),addr(e.nftItem),addr(e.seller),num(1),num(0),num(20261201),extr(),num(0x85)];
 assert.equal(decodeF03ProductGetter(productFields).queryId,'20261201');
 assert.equal(decodeF03ProductGetter(productFields).escrowId,'0');
 assert.equal(decodeF03EscrowRecordGetter(escrowFields).queryId,'20261201');
 assert.equal(decodeF03EscrowRecordGetter(escrowFields).recordEscrowId,'1');
 for(const [record,decoder] of [[productFields,decodeF03ProductGetter],[escrowFields,decodeF03EscrowRecordGetter]]){
   assert.throws(()=>decoder(record.slice(0,-1)),/size mismatch/);
   const bad=[...record];bad[bad.length-1]=num(0x84);
   assert.throws(()=>decoder(bad),/unexpected flattened struct tail/);
 }
});
