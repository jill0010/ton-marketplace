import {Address} from "@ton/core";
import {checkedV4Addresses} from "./marketplaceV4Seller.ts";
import {buildBuyProductV2Payload} from "./marketplaceV2.ts";

type V4Quote = {product_id:string;grossNano:string;reserveNano:string;totalNano:string;feeBps:number;platformFeeNano:string;sellerProceedsNano:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uint(value:unknown,bits:number) {
  if(typeof value!=="string"||!/^[1-9][0-9]{0,36}$/.test(value))throw Error("Invalid V4 purchase integer");
  const n=BigInt(value);
  if(n>=(1n<<BigInt(bits)))throw Error("V4 purchase integer out of range");
  return n;
}
export function buildV4WalletPurchase(input:{
  response:Record<string,unknown>;quote:V4Quote;productUuid:string;
  marketplace:string;escrow:string;wallet:string;chain:string;now:number;
}){
  const {response:r,quote:q}=input;
  const binding=checkedV4Addresses(input.marketplace,input.escrow),buyer=Address.parse(input.wallet);
  if(input.chain!=="-239"||buyer.workChain!==0||[binding.marketplace,binding.escrow].includes(buyer.toRawString())||
     r.success!==true||r.chain_version!=="v4"||r.network!=="mainnet"||r.wallet_request_claimed!==true||
     r.maySign!==false||r.mayBroadcast!==false||r.marketplace_address!==binding.marketplace||
     r.buyer_wallet_raw!==buyer.toRawString()||r.product_uuid!==input.productUuid||!uuid.test(input.productUuid)||
     typeof r.intent_id!=="string"||!uuid.test(r.intent_id)||r.product_id!==q.product_id||
     r.grossNano!==q.grossNano||r.reserveNano!==q.reserveNano||r.totalNano!==q.totalNano||
     r.feeBps!==q.feeBps||r.platformFeeNano!==q.platformFeeNano||r.sellerProceedsNano!==q.sellerProceedsNano)
     throw Error("V4 wallet intent does not match the confirmed quote");
  const product=uint(r.product_id,64),query=uint(r.query_id,64),gross=uint(r.grossNano,120);
  const total=gross+200000000n,deadline=r.deadline_seconds;
  if(q.reserveNano!=="200000000"||q.totalNano!==total.toString()||total>=(1n<<120n)||
     !Number.isInteger(q.feeBps)||q.feeBps<0||q.feeBps>500)throw Error("Invalid V4 checkout amounts");
  const fee=gross*BigInt(q.feeBps)/10000n;
  if(q.platformFeeNano!==fee.toString()||q.sellerProceedsNano!==(gross-fee).toString()||
     typeof deadline!=="number"||!Number.isSafeInteger(deadline)||!Number.isSafeInteger(input.now)||
     deadline<=input.now+15||deadline>input.now+300||deadline>0xffffffff)throw Error("Invalid or expired V4 checkout");
  return {network:"-239" as const,from:buyer.toRawString(),validUntil:deadline,messages:[{
    address:Address.parse(binding.marketplace).toString({bounceable:true,testOnly:false}),
    amount:total.toString(),payload:buildBuyProductV2Payload({productId:product,expectedPriceNano:gross,queryId:query,deadline})
  }]};
}
