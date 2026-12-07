// S09 payment-only finalized state writer. Native Lite Client verification
// occurs IN THIS PROCESS against independently indexed order facts before
// any authenticated Supabase RPC call. Operator booleans never grant finality.
// No signing, settlement broadcast or changes to NFT/reserve/payout states.
import {verifyMainnetBuyerPaymentProof} from "./v3-mainnet-buyer-payment-proof.mjs";
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute} from "node:path";
const HOST="qmvvlkierfiogituccbo.supabase.co";
const PATH="/functions/v1/v3-mainnet-payment-finality";
const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const UINT64=(1n<<64n)-1n;
function exactPositiveUint64(value){
 return typeof value==="string"&&/^[1-9][0-9]{0,19}$/.test(value)&&
  BigInt(value)<=UINT64;
}
function endpointUrl(value){
 let url;
 try{url=new URL(value)}catch{throw Error("Invalid S09 Mainnet finality endpoint");}
 if(url.protocol!=="https:"||url.hostname!==HOST||url.pathname!==PATH||
    url.port||url.search||url.hash||url.username||url.password)
  throw Error("Unpinned S09 Mainnet payment finality RPC endpoint");
 return url;
}
function verifyIndexedOrder(row){
 if(!row||typeof row.id!=="string"||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.id)||
    row.networkGlobalId!==-239||!RAW.test(row.marketplace??"")||
    !RAW.test(row.buyer??"")||!HASH.test(row.paymentTxHash??"")||
    !HASH.test(row.inboundMessageHash??"")||
    !exactPositiveUint64(row.orderId)||!exactPositiveUint64(row.productId)||
    !exactPositiveUint64(row.queryId)||
    typeof row.priceNano!=="string"||!/^[1-9][0-9]{0,35}$/.test(row.priceNano)||
    row.reserveNano!=="200000000"||row.paymentState!=="observed")
  throw Error("Untrusted Mainnet indexed buyer payment identity");
 return row;
}
/**
 * Called by the read-only VPS proof integration AFTER the indexed order is
 * loaded from the existing order database, not from an HTTP caller's claims.
 * An ambiguous reply is a reconciliation event, NOT a retry permission.
 *
 * @param {Object} args
 * @param {Object} args.indexedOrder  Immutable, previously indexed order facts
 * @param {Object} args.buyerProof    Raw native MC/shard proof bytes for buyer TX
 * @param {Object} args.marketplaceProof Raw native MC/shard proof bytes for recipient TX
 * @param {(value: Object)=>Promise<Object>} args.getCurrentIndexedOrder
 * @param {function} args.fetcher
 */
export async function finalizeMainnetVerifiedBuyerPayment({
 indexedOrder,buyerProof,marketplaceProof,scopedTokenFile,endpoint,
 getCurrentIndexedOrder,fetcher=fetch,v4Marketplace=null
}={}){
 const expected=verifyIndexedOrder(indexedOrder);
 if(v4Marketplace!==null&&(!RAW.test(v4Marketplace)||v4Marketplace!==expected.marketplace||["0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5","0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"].includes(v4Marketplace)))throw Error("V4 payment deployment mismatch");
 if(typeof getCurrentIndexedOrder!=="function"||
    !isAbsolute(scopedTokenFile??"")||
    /testnet/i.test(scopedTokenFile))
  throw Error("S09 payment finality scoped operator configuration incomplete");
 const fileStat=lstatSync(scopedTokenFile);
 if(!fileStat.isFile()||fileStat.isSymbolicLink()||
    (fileStat.mode&0o077)!==0||fileStat.size<65||fileStat.size>8192)
  throw Error("S09 scoped operator credential must be a private regular file");
 const scopedToken=readFileSync(scopedTokenFile,"utf8").trim();
 if(scopedToken.length<64||scopedToken.length>8192||!/^[a-zA-Z0-9._~+/=-]+$/.test(scopedToken))
  throw Error("Invalid S09 scoped operator credential");
 const url=endpointUrl(endpoint);
 // A TOCTOU-safe comparison of all immutable facts from a freshly loaded
 // indexed DB row immediately before heavyweight Lite Client verification.
 const current=verifyIndexedOrder(await getCurrentIndexedOrder(expected.orderId));
 for(const key of ["id","networkGlobalId","marketplace","buyer","orderId","productId",
  "queryId","priceNano","reserveNano","paymentTxHash","inboundMessageHash","paymentState"]){
  if(current[key]!==expected[key])
   throw Error("Mainnet indexed payment identity changed during verification");
 }
 const verified=verifyMainnetBuyerPaymentProof({
  buyer:current.buyer,marketplace:current.marketplace,
  productId:current.productId,queryId:current.queryId,
  priceNano:current.priceNano,
  buyerTransactionHash:buyerProof?.transactionHash,
  marketplaceTransactionHash:current.paymentTxHash,
  messageHash:current.inboundMessageHash,
  buyerProof,marketplaceProof
 });
 if(verified.masterchainProofVerified!==true||
    verified.buyerWalletRootVerified!==true||
    verified.marketplaceReceiptVerified!==true||
    verified.recipientFinalized!==true||
    verified.orderCompleted!==false||
    verified.maySign!==false||verified.mayBroadcast!==false||
    verified.marketplaceTransactionHash!==current.paymentTxHash||
    verified.inboundMessageHash!==current.inboundMessageHash||
    verified.buyerTransactionHash!==buyerProof?.transactionHash||
    verified.buyerTransactionLt!==buyerProof?.transactionLt||
    !exactPositiveUint64(verified.paymentTransactionLt)||
    !Number.isSafeInteger(verified.paymentMasterchainSeqno)||
    verified.paymentMasterchainSeqno<=0)
  throw Error("Mainnet buyer payment cryptographic proof incomplete");
 const response=await fetcher(url.href,{
  method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
  headers:{
   [v4Marketplace===null?"x-v3-payment-finality-token":"x-v4-payment-finality-token"]:scopedToken,
   "content-type":"application/json",
   "cache-control":"no-store"
  },
  body:JSON.stringify({action:"finalize",order_id:current.id,claim:{
   p_marketplace_raw:current.marketplace,
   p_chain_order_id:current.orderId,
   p_chain_product_id:current.productId,
   p_payment_query_id:current.queryId,
   p_buyer_wallet_raw:current.buyer,
   p_payment_tx_hash:current.paymentTxHash,
   p_inbound_message_hash:current.inboundMessageHash,
   p_payment_tx_lt:verified.paymentTransactionLt,
   p_payment_masterchain_seqno:verified.paymentMasterchainSeqno,
   p_buyer_tx_hash:verified.buyerTransactionHash,
   p_buyer_tx_lt:verified.buyerTransactionLt
  }})
 });
 if(!response?.ok)throw Error("S09 Mainnet finality persistence uncertain; reconcile, do not retry blindly");
 const result=await response.json();
 if(result?.success!==true||result?.paymentFinalized!==true||
    result?.orderId!==current.id||result?.networkGlobalId!==-239||
    result?.maySign!==false||result?.mayBroadcast!==false||
    (v4Marketplace!==null&&(result?.chainVersion!=="v4"||result?.marketplace!==v4Marketplace)))
  throw Error("S09 Mainnet finality acknowledgement invalid");
 return Object.freeze({
  paymentFinalized:true,orderId:current.orderId,
  marketplace:current.marketplace,paymentTxHash:current.paymentTxHash,
  nftDeliveryFinalized:false,reserveRefundFinalized:false,
  sellerPayoutFinalized:false,platformPayoutFinalized:false,
  orderCompleted:false,maySign:false,mayBroadcast:false
 });
}
