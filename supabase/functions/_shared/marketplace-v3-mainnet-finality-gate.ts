/**
 * S09 Mainnet buyer projection finality gate.
 *
 * A signed settlement statement, 3/3 quorum, TON Center getter, or worker
 * Vault observation does NOT prove all four buyer-visible phases are final.
 *
 * Accept only an independently attested, order/Marketplace-bound *set*
 * of finalized transaction receipts. This module checks the envelope and
 * cross-receipt identity, not cryptographic TON inclusion itself. The caller
 * MUST authenticate the underlying Lite Client proof bytes independently.
 *
 * No signing, RPC, database write, or release authorization lives here.
 */
export type V3MainnetFinalityPhase =
  "payment_inbound" | "nft_delivery" | "reserve_refund_receipt" |
  "seller_payout" | "platform_payout" | "reserve_attestation";

export type V3MainnetFinalityReceipt = Readonly<{
  kind: V3MainnetFinalityPhase;
  networkGlobalId: -239;
  marketplace: string;
  orderId: string;
  account: string;
  transactionHash: string;
  transactionLt: string;
  masterchainSeqno: number;
  exactTransactionIncluded: true;
  masterchainProofVerified: true;
  recipientFinalized: true;
}>;

export type V3MainnetFinalityDecision = Readonly<{
  complete: boolean;
  payment: boolean;
  nftDelivery: boolean;
  reserve: boolean;
  settlement: boolean;
  networkGlobalId: -239;
  orderId: string;
  marketplace: string;
  maySign: false;
  mayBroadcast: false;
}>;

const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const UINT64=18446744073709551615n;
const PHASES=new Set<V3MainnetFinalityPhase>([
 "payment_inbound","nft_delivery","reserve_refund_receipt",
 "seller_payout","platform_payout","reserve_attestation"
]);

export function inspectV3MainnetFinalityReceiptSet(input:{
 marketplace:string;
 orderId:string;
 buyer:string;
 seller:string;
 platformTreasury:string;
 nftItem:string;
 receipts:readonly V3MainnetFinalityReceipt[];
}):V3MainnetFinalityDecision {
 const {marketplace,orderId,buyer,seller,platformTreasury,nftItem,receipts}=input;
 if(!RAW.test(marketplace)||!RAW.test(buyer)||!RAW.test(seller)||
    !RAW.test(platformTreasury)||!RAW.test(nftItem)||
    !/^[1-9][0-9]{0,19}$/.test(orderId)||
    BigInt(orderId)>UINT64||!Array.isArray(receipts)||receipts.length>12)
  throw Error("Invalid Mainnet finality order identity");
 const seen=new Set<string>();
 const kinds=new Set<V3MainnetFinalityPhase>();
 for(const r of receipts){
  if(!r||typeof r!=="object"||r.networkGlobalId!==-239||
     r.marketplace!==marketplace||r.orderId!==orderId||
     !PHASES.has(r.kind)||!RAW.test(r.account)||
     !HASH.test(r.transactionHash)||!/^[1-9][0-9]{0,19}$/.test(r.transactionLt)||
     !Number.isSafeInteger(r.masterchainSeqno)||r.masterchainSeqno<1||
     r.exactTransactionIncluded!==true||
     r.masterchainProofVerified!==true||r.recipientFinalized!==true)
   throw Error("Unverified Mainnet receipt must not advance buyer order");
  // One transaction can contain several messages, but reusing the same
  // receipt as multiple independent phase confirmations is forbidden.
  const tx=r.account+":"+r.transactionHash+":"+r.transactionLt;
  if(seen.has(tx)||kinds.has(r.kind))
   throw Error("Duplicated Mainnet finality transaction or phase");
  seen.add(tx); kinds.add(r.kind);
  if(r.kind==="nft_delivery"&&r.account!==nftItem)
   throw Error("Finalized NFT delivery must bind the NFT item");
  if(r.kind==="reserve_refund_receipt"&&r.account!==buyer)
   throw Error("Finalized reserve refund must bind the buyer wallet");
  if(r.kind==="payment_inbound"&&r.account!==marketplace)
   throw Error("Finalized payment must bind the Marketplace");
  if(r.kind==="seller_payout"&&r.account!==seller)
   throw Error("Finalized seller payout must bind the indexed seller");
  if(r.kind==="platform_payout"&&r.account!==platformTreasury)
   throw Error("Finalized platform payout must bind the configured treasury");
 }
 const payment=kinds.has("payment_inbound");
 const nftDelivery=kinds.has("nft_delivery");
 // Reserve attestation alone may be a signed accounting statement; it is
 // NOT proof that the buyer received the 0.2 TON refund. Only a recipient
 // transaction cryptographically anchored to the buyer account may close it.
 const reserve=kinds.has("reserve_refund_receipt");
 const settlement=kinds.has("seller_payout")&&kinds.has("platform_payout");
 return Object.freeze({
  complete:payment&&nftDelivery&&reserve&&settlement,
  payment,nftDelivery,reserve,settlement,
  networkGlobalId:-239,marketplace,orderId,maySign:false,mayBroadcast:false
 });
}
