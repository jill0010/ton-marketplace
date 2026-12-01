// F03-01 isolated Marketplace V3: read-only proof for publish reservation.
// No private key, transaction sending, or auto retry of the publish operation.
import {Address,Cell,beginCell} from '@ton/core';
import {pathToFileURL} from 'node:url';
import {F03_CANDIDATES} from './s08-f03-testnet-account-preflight.mjs';
import {F03_LISTING_NFT,observeF03Listing} from './s08-f03-listing-readonly-preflight.mjs';
import {inspectF03CollectionData,verifyF03CollectionStep} from './s08-f03-listing-step-evidence.mjs';
import {decodeV3IntegerGetter} from './verify-v3-production-testnet-bindings.mjs';
import {normalizeV3TestnetAddress} from './verify-v3-testnet.mjs';
import {V3_TESTNET_TREASURY} from './verify-v3-testnet-bindings.mjs';

const ENDPOINT='https://testnet.toncenter.com/api/v2';
const NFT_COLLECTION='0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc';
const PRODUCT_ID=1n,QUERY_ID=20261201n;
function decodeSingleUInt(stack,label){
 if(!Array.isArray(stack)||stack.length!==1)throw Error(label+' getter stack length mismatch');
 return decodeV3IntegerGetter(stack);
}
async function rpc(endpoint,payload,fetcher,apiKey){
 const headers={'Content-Type':'application/json',...(apiKey?{'X-API-Key':apiKey}:{})};
 const result=await fetcher(ENDPOINT+endpoint,{method:'POST',headers,body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!result.ok)throw Error('Testnet RPC HTTP '+result.status);
 const response=await result.json();
 if(response.ok!==true||!response.result)throw Error('Invalid Testnet RPC response');
 return response.result;
}
function decodeNullableUint(stack,label){
 if(!Array.isArray(stack)||stack.length!==1)throw Error(label+' malformed stack');
 const [type,value]=stack[0];
 if((type==='null'||type==='tvm.Null')&&value===null)return null;
 if(type==='list'&&Array.isArray(value?.elements)&&value.elements.length===0)return null;
 if(type!=='num')throw Error(label+' unexpected stack type '+String(type));
 return decodeSingleUInt(stack,label);
}
export function verifyF03PublishPostflight(proof){
 if(!proof||proof.networkGlobalId!==-3||proof.productId!==PRODUCT_ID.toString()||proof.queryId!==QUERY_ID.toString())throw Error('Wrong network, product ID or query ID');
 const p=proof.product??{},e=proof.escrow??{},n=proof.nft??{};
 const escrowId=BigInt(e.escrowId??'0');
 if(escrowId<=0n||BigInt(p.escrowId??'0')!==escrowId||BigInt(e.recordEscrowId??'0')!==escrowId)throw Error('Escrow reservation ID mismatch');
 if(p.status!=='1'||e.status!=='0')throw Error('Product or escrow not in pending state');
 if(p.queryId!==QUERY_ID.toString()||e.queryId!==QUERY_ID.toString()||p.id!==PRODUCT_ID.toString()||e.productId!==PRODUCT_ID.toString())throw Error('Product/escrow query relationship mismatch');
 if(p.seller!==normalizeV3TestnetAddress(V3_TESTNET_TREASURY)||e.seller!==p.seller)throw Error('Seller mismatch');
 if(p.nftItem!==normalizeV3TestnetAddress(F03_LISTING_NFT)||e.nftItem!==p.nftItem)throw Error('NFT identity mismatch');
 if(p.collection!==NFT_COLLECTION||e.collection!==p.collection||p.itemIndex!=='1'||e.itemIndex!=='1'||p.kind!=='3'||e.kind!=='3')throw Error('NFT collection/item details mismatch');
 if(p.priceNanoton!=='10000000')throw Error('Unexpected testnet product price');
 if(n.owner!==normalizeV3TestnetAddress(V3_TESTNET_TREASURY))throw Error('NFT owner changed before transfer');
 if(proof.assetProductId!=='1'||proof.assetEscrowId!==escrowId.toString())throw Error('Asset index mismatches reservation');
 if(proof.nextProductId!=='2'||proof.nextQueryId!=='20261202'||proof.nextOrderId!=='1')throw Error('Post-publish counter mismatch');
 return {reservationVerified:true,transferAuthorized:false,transactionSent:false,mainnetApproved:false};
}
// Production getter results include nested tuple/cell BOCs and must be decoded
// against the exact generated Tolk record schema before passing the proof.
export async function observeF03PublishPostflight({fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??''}={}){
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
 const proof={networkGlobalId:-3,productId:PRODUCT_ID.toString(),queryId:QUERY_ID.toString(),
  product:{status:decodeNullableUint(pStatus,'status')?.toString()??null,
   queryId:decodeNullableUint(pQuery,'query')?.toString()??null,
   escrowId:decodeNullableUint(pEscrow,'productEscrowId')?.toString()??null},
  escrow:{escrowId:decodeSingleUInt(reservation,'escrowIdForQuery')?.toString()},
  nextProductId:decodeSingleUInt(nextProduct,'nextProductId').toString(),
  nextQueryId:decodeSingleUInt(nextQuery,'nextQueryId').toString(),
  nextOrderId:decodeSingleUInt(nextOrder,'nextOrderId').toString()};
 // Postflight must be independently complete: numeric relationships alone do
 // NOT prove identity, product price, escrow record fields or NFT ownership.
 // Until record decoders and exact evidence are implemented, fail closed.
 throw Error('F03_PUBLISH_RECORD_IDENTITY_DECODING_REQUIRED '+JSON.stringify(proof));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await observeF03PublishPostflight(),null,2));}
 catch(e){console.error('F03_PUBLISH_POSTFLIGHT_BLOCKED: '+e.message);process.exitCode=1;}
}
