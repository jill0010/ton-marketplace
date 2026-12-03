// F03-01 isolated Marketplace V3: read-only proof for publish reservation.
// No private key, transaction sending, or auto retry of the publish operation.
import {Address,Cell,beginCell} from '@ton/core';
import {pathToFileURL} from 'node:url';
import {F03_REFRESHED_CANDIDATES as F03_CANDIDATES} from './s08-f03-deployment-step-preflight.mjs';
import {F03_LISTING_NFT} from './s08-f03-listing-readonly-preflight.mjs';
import {decodeV3IntegerGetter} from './verify-v3-production-testnet-bindings.mjs';
import {normalizeV3TestnetAddress} from './verify-v3-testnet.mjs';
import {V3_TESTNET_OWNER} from './verify-v3-testnet-bindings.mjs';

const ENDPOINT='https://testnet.toncenter.com/api/v2';
const NFT_COLLECTION='0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc';
const PRODUCT_ID=1n,QUERY_ID=20261203n;
function decodeSingleUInt(stack,label){
 if(!Array.isArray(stack)||stack.length!==1)throw Error(label+' getter stack length mismatch');
 return decodeV3IntegerGetter(stack);
}
// Read-only TON Center getters can be throttled; serialize concurrent
// observations and retry ONLY safe RPC reads (never any funded script).
let rpcQueue=Promise.resolve();
async function rpc(endpoint,payload,fetcher,apiKey){
 const job=rpcQueue.then(async()=>{
  const headers={'Content-Type':'application/json',...(apiKey?{'X-API-Key':apiKey}:{})};
  for(let attempt=0;attempt<5;attempt++){
   await new Promise(resolve=>setTimeout(resolve,950));
   const result=await fetcher(ENDPOINT+endpoint,{method:'POST',headers,body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(20000)});
   if([429,500,502,503,504].includes(result.status)&&attempt<4){
    await new Promise(resolve=>setTimeout(resolve,Math.min(2000*2**attempt,12000)));
    continue;
   }
   if(!result.ok)throw Error('Testnet RPC HTTP '+result.status);
   const response=await result.json();
   if(response.ok!==true||!response.result)throw Error('Invalid Testnet RPC response');
   return response.result;
  }
  throw Error('Testnet read-only RPC retry exhausted');
 });
 rpcQueue=job.catch(()=>{});
 return job;
}
function decodeNullableUint(stack,label){
 if(!Array.isArray(stack)||stack.length!==1)throw Error(label+' malformed stack');
 const [type,value]=stack[0];
 if((type==='null'||type==='tvm.Null')&&value===null)return null;
 if(type==='list'&&Array.isArray(value?.elements)&&value.elements.length===0)return null;
 if(type!=='num')throw Error(label+' unexpected stack type '+String(type));
 return decodeSingleUInt(stack,label);
}
export function verifyF03PublishPostflight(proof,{deposited=false}={}){
 if(!proof||proof.networkGlobalId!==-3||proof.productId!==PRODUCT_ID.toString()||proof.queryId!==QUERY_ID.toString())throw Error('Wrong network, product ID or query ID');
 const p=proof.product??{},e=proof.escrow??{},n=proof.nft??{};
 const escrowId=BigInt(e.escrowId??'0');
 // MarketplaceV3 intentionally stores product.escrowId=0 while Pending (status 1).
 // It is populated only after EscrowDepositedV2 confirms the NFT transfer.
 // The immutable pending reservation is identified via escrowIdForQueryV2.
 if(escrowId!==1n||p.escrowId!==(deposited?'1':'0')||BigInt(e.recordEscrowId??'0')!==escrowId)throw Error('Escrow pending reservation ID mismatch');
 if(p.status!==(deposited?'2':'1')||e.status!==(deposited?'1':'0'))throw Error('Product or escrow not in pending state');
 if(p.queryId!==QUERY_ID.toString()||e.queryId!==QUERY_ID.toString()||p.id!==PRODUCT_ID.toString()||e.productId!==PRODUCT_ID.toString())throw Error('Product/escrow query relationship mismatch');
 if(p.seller!==normalizeV3TestnetAddress(V3_TESTNET_OWNER)||e.seller!==p.seller)throw Error('Seller mismatch');
 if(p.nftItem!==normalizeV3TestnetAddress(F03_LISTING_NFT)||e.nftItem!==p.nftItem)throw Error('NFT identity mismatch');
 if(p.collection!==NFT_COLLECTION||e.collection!==p.collection||p.itemIndex!=='1'||e.itemIndex!=='1'||p.kind!=='3'||e.kind!=='3')throw Error('NFT collection/item details mismatch');
 if(p.priceNanoton!=='10000000')throw Error('Unexpected testnet product price');
 if(n.owner!==normalizeV3TestnetAddress(deposited?F03_CANDIDATES.escrow:V3_TESTNET_TREASURY))throw Error('NFT owner changed before transfer');
 if(proof.assetProductId!=='1'||proof.assetEscrowId!==escrowId.toString())throw Error('Asset index mismatches reservation');
 if(proof.nextProductId!=='2'||proof.nextQueryId!=='20261204'||proof.nextOrderId!=='1')throw Error('Post-publish counter mismatch');
 return {reservationVerified:true,depositVerified:deposited,transferAuthorized:false,transactionSent:false,mainnetApproved:false};
}
// The Tolk record getter returns an optional tuple of the full TLB struct.
// Only an explicit tuple with all required fields is acceptable; null/empty
// structures must never be considered successful publication.
function stackItem(item,label) {
 if(!Array.isArray(item)||item.length!==2)throw Error(label+' invalid TVM stack element');
 return item;
}
function tupleElements(item,label){
 const [kind,value]=stackItem(item,label);
 if(kind!=='tuple'&&kind!=='tvm.Tuple')throw Error(label+' not a TVM tuple: '+String(kind));
 const elements=Array.isArray(value)?value:value?.elements;
 if(!Array.isArray(elements))throw Error(label+' tuple elements missing');
 return elements;
}
function numberField(item,label){
 const [kind,value]=stackItem(item,label);
 if(kind!=='num')throw Error(label+' is not numeric');
 return decodeV3IntegerGetter([item]).toString();
}
function addressField(item,label){
 const [kind,value]=stackItem(item,label);
 if(!['slice','cell','tvm.Slice','tvm.Cell'].includes(kind)||typeof value?.bytes!=='string')throw Error(label+' address not cell/slice');
 const roots=Cell.fromBoc(Buffer.from(value.bytes,'base64'));
 if(roots.length!==1)throw Error(label+' invalid BOC root count');
 const slice=roots[0].beginParse(),address=slice.loadAddress();
 if(!address||slice.remainingBits!==0||slice.remainingRefs!==0)throw Error(label+' malformed address');
 return normalizeV3TestnetAddress(address.toRawString());
}
function extraCell(item,label){
 const [kind,value]=stackItem(item,label);
 if(!['cell','tvm.Cell'].includes(kind)||typeof value?.bytes!=='string')throw Error(label+' missing cell');
 const roots=Cell.fromBoc(Buffer.from(value.bytes,'base64'));
 if(roots.length!==1)throw Error(label+' invalid cell');
 const s=roots[0].beginParse();
 const collection=s.loadAddress(),index=s.loadUintBig(256),kindValue=s.loadUint(8);
 if(!collection||s.remainingBits!==0||s.remainingRefs!==0)throw Error(label+' invalid extra layout');
 return {collection:normalizeV3TestnetAddress(collection.toRawString()),itemIndex:index.toString(),kind:String(kindValue)};
}
// Live TON Center returns Tolk optional structs as flattened fields with a
// final struct serialization tag. Earlier offline mocks returned one TVM tuple.
// Accept ONLY the exact observed type layout and fixed tag; reject all unknown
// encodings instead of silently dropping an extra return value.
function fullRecordFields(stack,label,size,tag){
 if(!Array.isArray(stack))throw Error(label+' missing getter stack');
 if(stack.length===1){
  const values=tupleElements(stack[0],label);
  if(values.length!==size)throw Error(label+' tuple field count mismatch');
  return values;
 }
 if(stack.length!==size+1)throw Error(label+' getter size mismatch');
 const marker=stack[size];
 if(!Array.isArray(marker)||marker[0]!=='num'||decodeV3IntegerGetter([marker])!==BigInt(tag))
  throw Error(label+' unexpected flattened struct tail');
 return stack.slice(0,size);
}
export function decodeF03ProductGetter(stack){
 const values=fullRecordFields(stack,'productV2',10,0x87);
 const data={
  id:numberField(values[0],'product.id'),seller:addressField(values[1],'product.seller'),
  nftItem:addressField(values[2],'product.nftItem'),priceNanoton:numberField(values[3],'product.price'),
  escrowId:numberField(values[4],'product.escrowId'),queryId:numberField(values[5],'product.queryId'),
  refundQueryId:numberField(values[6],'product.refundQueryId'),status:numberField(values[7],'product.status'),
  createdAt:numberField(values[8],'product.createdAt'),...extraCell(values[9],'product.extra')
 };
 return data;
}
export function decodeF03EscrowRecordGetter(stack){
 const values=fullRecordFields(stack,'escrowRecordV2',7,0x85);
 return {
  recordEscrowId:numberField(values[0],'escrow.escrowId'),
  nftItem:addressField(values[1],'escrow.nftItem'),seller:addressField(values[2],'escrow.seller'),
  productId:numberField(values[3],'escrow.productId'),status:numberField(values[4],'escrow.status'),
  queryId:numberField(values[5],'escrow.queryId'),...extraCell(values[6],'escrow.extra')
 };
}
// Production getter results include nested tuple/cell BOCs and must be decoded
// against the exact generated Tolk record schema before passing the proof.
export async function verifyF03BeforePublish({fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??''}={}){
 // The existing F03 collection preflight checks all four code hashes, bindings,
 // on-chain collection configuration, pinned Treasury ownership and unused
 // product/query/escrow indexes. It must report step 4, no earlier stage.
 const {readOnlyF03ListingEvidence}=await import('./s08-f03-listing-step-evidence.mjs');
 const evidence=await readOnlyF03ListingEvidence(4,{fetcher,apiKey});
 if(evidence.availableNextStep!==4||evidence.collectionEvidence.status!==1||
    evidence.collectionStatusVerified!==true)throw Error('F03 publish preflight failed');
 return {...evidence,mayRequestSingleTestnetPublish:true,transactionAuthorized:false};
}
export async function observeF03PublishPostflight({fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??'',deposited=false}={}){
 const marketplace=F03_CANDIDATES.marketplace,escrow=F03_CANDIDATES.escrow;
 const query=async(address,method,stack=[])=>{
  const r=await rpc('/runGetMethod',{address,method,stack},fetcher,apiKey);
  if(r.exit_code!==0||!Array.isArray(r.stack))throw Error('Getter failure: '+method);
  return r.stack;
 };
 const arg=n=>[['num','0x'+n.toString(16)]];
 const [pStatus,pQuery,pEscrow,reservation,nextProduct,nextQuery,nextOrder]=await Promise.all([
  query(marketplace,'productStatusV2',arg(PRODUCT_ID)),
  query(marketplace,'productQueryIdV2',arg(PRODUCT_ID)),
  query(marketplace,'productEscrowIdV2',arg(PRODUCT_ID)),
  query(escrow,'escrowIdForQueryV2',arg(QUERY_ID)),
  query(marketplace,'nextProductIdV2'),
  query(marketplace,'nextQueryIdV2'),
  query(marketplace,'nextOrderIdV3'),
 ]);
 const id=decodeSingleUInt(reservation,'escrowIdForQuery');
 if(id<=0n)throw Error('Escrow reservation not created; publish not confirmed');
 // Never accept a wallet submission as proof of record creation.
 const [productStack,recordStack]=await Promise.all([
   query(marketplace,'productV2',arg(PRODUCT_ID)),
   query(escrow,'escrowRecordV2',arg(id)),
 ]);
 const addressSlice=beginCell().storeAddress(Address.parse(F03_LISTING_NFT)).endCell().toBoc().toString('base64');
 const [assetProduct,assetEscrow,nftData]=await Promise.all([
   query(marketplace,'assetProductIdV2',[['tvm.Slice',addressSlice]]),
   query(escrow,'assetEscrowIdV2',[['tvm.Slice',addressSlice]]),
   query(F03_LISTING_NFT,'get_nft_data')
 ]);
 if(nftData.length!==5)throw Error('NFT getter wrong length');
 const owner=addressField(nftData[3],'NFT.owner');
 const product=decodeF03ProductGetter(productStack),record=decodeF03EscrowRecordGetter(recordStack);
 const proof={networkGlobalId:-3,productId:PRODUCT_ID.toString(),queryId:QUERY_ID.toString(),
  product,escrow:{escrowId:id.toString(),...record},nft:{owner},
  assetProductId:decodeNullableUint(assetProduct,'assetProductId')?.toString()??null,
  assetEscrowId:decodeNullableUint(assetEscrow,'assetEscrowId')?.toString()??null,
  nextProductId:decodeSingleUInt(nextProduct,'nextProductId').toString(),
  nextQueryId:decodeSingleUInt(nextQuery,'nextQueryId').toString(),
  nextOrderId:decodeSingleUInt(nextOrder,'nextOrderId').toString()};
 if(product.status!==(decodeNullableUint(pStatus,'productStatus')?.toString()??null)||
    product.queryId!==(decodeNullableUint(pQuery,'productQueryId')?.toString()??null)||
    product.escrowId!==(decodeNullableUint(pEscrow,'productEscrowId')?.toString()??null))
   throw Error('Product getter fields disagree with record');
 const verdict=verifyF03PublishPostflight(proof,{deposited});
 return {...proof,...verdict,noTransactionSent:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await observeF03PublishPostflight({deposited:process.argv[2]==='deposit'}),null,2));}
 catch(e){console.error('F03_PUBLISH_POSTFLIGHT_BLOCKED: '+e.message);process.exitCode=1;}
}
