// F03-01 isolated TESTNET purchase readiness, strictly read-only.
// Uses completed Stage 5 custody proof. No keys, wallet creation or broadcasts.
import {pathToFileURL} from 'node:url';
import {observeF03PublishPostflight} from './s08-f03-listing-publish-evidence.mjs';
import {F03_REFRESHED_CANDIDATES as F03_CANDIDATES} from './s08-f03-deployment-step-preflight.mjs';
import {normalizeV3TestnetAddress} from './verify-v3-testnet.mjs';
import {V3_TESTNET_OWNER,V3_TESTNET_TREASURY} from './verify-v3-testnet-bindings.mjs';
import {decodeV3IntegerGetter} from './verify-v3-production-testnet-bindings.mjs';

const ENDPOINT='https://testnet.toncenter.com/api/v2';
const MIN_BUYER_NANO=300_000_000n; // 0.21 TON purchase + allowance for wallet/network fees
const BUY_QUERY_ID=20271204n; // 20261204 + 10000, as in the Tolk buyer script
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function request(url,options,fetcher){
 for(let i=0;i<5;i++){
  const r=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});
  if([429,500,502,503,504].includes(r.status)&&i<4){await delay(Math.min(2000*2**i,12000));continue;}
  if(!r.ok)throw Error('TESTNET RPC HTTP '+r.status);
  const j=await r.json();
  if(j?.ok!==true||!j.result)throw Error('Malformed TESTNET RPC response');
  return j.result;
 }
 throw Error('TESTNET RPC unavailable');
}
function optionalInteger(stack,label){
 if(!Array.isArray(stack)||stack.length!==1)throw Error('Invalid '+label+' getter stack');
 const [type,value]=stack[0];
 if((type==='null'||type==='tvm.Null')&&value===null)return null;
 if(type==='list'&&Array.isArray(value?.elements)&&value.elements.length===0)return null;
 if(type!=='num')throw Error('Unexpected '+label+' getter type');
 return decodeV3IntegerGetter(stack);
}
export function verifyF03PurchaseReadiness({custody,buyerBalanceNano,orderId,paymentQueryUsed}){
 if(custody?.reservationVerified!==true||custody.depositVerified!==true||custody.nextOrderId!=='1')throw Error('Stage 5 custody proof not current');
 if(custody.product?.status!=='2'||custody.product?.escrowId!=='1'||custody.escrow?.status!=='1')throw Error('NFT is not active in escrow');
 const seller=normalizeV3TestnetAddress(V3_TESTNET_OWNER);
 const buyer=normalizeV3TestnetAddress(V3_TESTNET_TREASURY);
 if(seller===buyer||custody.product.seller!==seller)throw Error('Buyer and seller mismatch');
 if(custody.product.priceNanoton!=='10000000'||custody.product.id!=='1')throw Error('Product or price changed');
 if(custody.nextQueryId!=='20261204')throw Error('Query counter changed');
 if(orderId!==null)throw Error('Product has an associated order: NEVER pay again');
 if(paymentQueryUsed!==false)throw Error('Payment query is already used or unverified');
 const balance=BigInt(buyerBalanceNano);
 if(balance<MIN_BUYER_NANO)throw Error('Buyer balance below 0.3 TEST TON safe minimum');
 return {networkGlobalId:-3,productId:'1',escrowId:'1',seller,buyer,priceNanoton:'10000000',
  paymentAndReserveNanoton:'210000000',buyerBalanceNano:balance.toString(),minimumBuyerBalanceNano:MIN_BUYER_NANO.toString(),
  paymentQueryId:BUY_QUERY_ID.toString(),custodyVerified:true,noPreviousOrder:true,unusedPaymentQuery:true,
  purchasePreflightPassed:true,transactionAuthorized:false,noTransactionSent:true,mainnetApproved:false};
}
export async function observeF03PurchaseReadiness({fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??''}={}){
 const custody=await observeF03PublishPostflight({fetcher,apiKey,deposited:true});
 const headers={'Content-Type':'application/json',...(apiKey?{'X-API-Key':apiKey}:{})};
 const buyerUrl=new URL(ENDPOINT+'/getAddressInformation');
 buyerUrl.searchParams.set('address',V3_TESTNET_TREASURY);
 const account=await request(buyerUrl.toString(),{method:'GET',headers},fetcher);
 if(account.state!=='active'||!/^[0-9]+$/.test(String(account.balance)))throw Error('TESTNET buyer account not active or balance invalid');
 async function getter(method,stack=[]){
  const r=await request(ENDPOINT+'/runGetMethod',{method:'POST',headers,body:JSON.stringify({address:F03_CANDIDATES.marketplace,method,stack})},fetcher);
  if(r.exit_code!==0||!Array.isArray(r.stack))throw Error('Getter failed '+method);
  return r.stack;
 }
 const order=await getter('orderIdForProductV2',[['num','0x1']]);
 const query=await getter('paymentQueryUsedV3',[['num','0x'+BUY_QUERY_ID.toString(16)]]);
 const queryValue=decodeV3IntegerGetter(query);
 if(queryValue!==0n&&queryValue!==-1n)throw Error('Invalid payment query used flag');
 return verifyF03PurchaseReadiness({custody,buyerBalanceNano:account.balance,
  orderId:optionalInteger(order,'orderIdForProductV2')?.toString()??null,paymentQueryUsed:queryValue!==0n});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await observeF03PurchaseReadiness(),null,2));}
 catch(e){console.error('F03_PURCHASE_PREFLIGHT_BLOCKED: '+e.message);process.exitCode=1;}
}
