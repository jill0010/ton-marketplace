import {quoteAnchorNano} from "../../supabase/functions/_shared/marketplace-v4-sale-terms";
import { Address, Cell, toNano } from "@ton/core";
import { MARKETPLACE_V2_OPCODES, buildBuyProductV2Payload, createMarketplaceV2PaymentQueryId } from "./marketplaceV2";
import {
  MARKETPLACE_V3_MAINNET_CHAIN,
  MARKETPLACE_V3_RESERVE_NANO,
} from "./marketplaceV3";

export type MarketplaceV3MainnetQuote = Readonly<{
  network: typeof MARKETPLACE_V3_MAINNET_CHAIN;
  address: string;
  productId: bigint;
  priceNano: bigint;
  reserveNano: bigint;
  totalNano: bigint;
  queryId: bigint;
  deadline: number;
  payload: string;
}>;


/**
 * Prepare a Mainnet quote entirely in memory. This does not establish
 * listing eligibility and cannot authorize wallet submission.
 */
export function prepareMarketplaceV3MainnetQuote(input: {
  marketplaceAddress: string;
  productId: bigint;
  priceNano: bigint;
  nowSeconds: number;
  queryId?: bigint;
  deadlineSeconds?: number;
}): MarketplaceV3MainnetQuote {
  const address = Address.parseFriendly(input.marketplaceAddress);
  if (address.isTestOnly || address.address.workChain !== 0) {
    throw new Error("Mainnet quote requires a non-test-only Marketplace address");
  }
  if (!Number.isSafeInteger(input.nowSeconds) || input.nowSeconds <= 0 ||
      input.nowSeconds + 300 > 0xffff_ffff) {
    throw new Error("Invalid V3 Mainnet quote time");
  }
  if (input.productId <= 0n || input.productId > 0xffff_ffff_ffff_ffffn ||
      input.priceNano <= 0n ||
      input.priceNano + MARKETPLACE_V3_RESERVE_NANO >= (1n << 120n)) {
    throw new Error("Invalid Mainnet listing identity or price");
  }
  const queryId = input.queryId ?? createMarketplaceV2PaymentQueryId();
  if (queryId <= 0n || queryId > 0xffff_ffff_ffff_ffffn) {
    throw new Error("Invalid Mainnet payment query ID");
  }
  const deadline = input.deadlineSeconds ?? input.nowSeconds + 300;
  if (!Number.isSafeInteger(deadline) ||
      deadline <= input.nowSeconds + 15 ||
      deadline > input.nowSeconds + 300) {
    throw new Error("Mainnet server purchase intent is expired or invalid");
  }
  return Object.freeze({
    network: MARKETPLACE_V3_MAINNET_CHAIN,
    address: address.address.toString({ testOnly: false, bounceable: true }),
    productId: input.productId,
    priceNano: input.priceNano,
    reserveNano: MARKETPLACE_V3_RESERVE_NANO,
    totalNano: input.priceNano + MARKETPLACE_V3_RESERVE_NANO,
    queryId,
    deadline,
    payload: buildBuyProductV2Payload({
      productId: input.productId,
      expectedPriceNano: input.priceNano,
      queryId,
      deadline,
    }),
  });
}

/**
 * Converts one newly verified V3 Mainnet quote into the exact TON Connect
 * envelope. This function is not authorization: the caller must have freshly
 * checked on-chain listing, NFT custody, seller, order, price and bindings.
 * Pure envelope preparation only; no wallet submission or release authorization.
 */
export function buildMarketplaceV3MainnetWalletRequest(input: {
  quote: MarketplaceV3MainnetQuote;
  expectedMarketplaceAddress: string;
  walletChain: string;
  buyerAddress: string;
  nowSeconds: number;
}) {
  const { quote, walletChain, buyerAddress, nowSeconds } = input;
  if (walletChain !== MARKETPLACE_V3_MAINNET_CHAIN ||
      quote.network !== MARKETPLACE_V3_MAINNET_CHAIN) {
    throw new Error("V3 wallet checkout is restricted to TON Mainnet");
  }
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds <= 0 ||
      !Number.isSafeInteger(quote.deadline) ||
      quote.deadline <= nowSeconds + 15 ||
      quote.deadline > nowSeconds + 300) {
    throw new Error("V3 Mainnet purchase quote has expired or is invalid");
  }
  const recipient = Address.parseFriendly(quote.address);
  const buyer = Address.parse(buyerAddress);
  if (recipient.isTestOnly || !recipient.address.equals(Address.parse(input.expectedMarketplaceAddress)) || recipient.address.workChain !== 0 ||
      buyer.workChain !== 0 || buyer.equals(recipient.address)) {
    throw new Error("Invalid V3 Mainnet contract or buyer address");
  }
  if (quote.productId <= 0n || quote.productId > 0xffff_ffff_ffff_ffffn ||
      quote.queryId <= 0n || quote.queryId > 0xffff_ffff_ffff_ffffn ||
      quote.priceNano <= 0n ||
      quote.reserveNano !== MARKETPLACE_V3_RESERVE_NANO ||
      quote.reserveNano !== toNano("0.2") ||
      quote.totalNano !== quote.priceNano + quote.reserveNano) {
    throw new Error("Invalid V3 Mainnet purchase amount or identity");
  }
  const body = Cell.fromBase64(quote.payload).beginParse();
  if (body.loadUint(32) !== MARKETPLACE_V2_OPCODES.buyProduct ||
      body.loadUintBig(64) !== quote.productId ||
      body.loadCoins() !== quote.priceNano ||
      body.loadUintBig(64) !== quote.queryId ||
      body.loadUint(32) !== quote.deadline ||
      body.remainingBits !== 0 || body.remainingRefs !== 0) {
    throw new Error("V3 Mainnet payment payload does not match verified quote");
  }
  return {
    network: MARKETPLACE_V3_MAINNET_CHAIN,
    from: buyer.toRawString(),
    validUntil: quote.deadline,
    messages: [{
      address: recipient.address.toString({ testOnly: false, bounceable: true }),
      amount: quote.totalNano.toString(10),
      payload: quote.payload,
    }],
  };
}

// V4 keeps the same on-chain buy opcode/schema, but a V3 intent can never
// become a V4 wallet envelope. Only an explicitly authorized V4 intent can
// prepare one; this pure function never sends a wallet transaction.
export function buildMarketplaceV4MainnetWalletRequest(input:{
  intent:Record<string,unknown>;
  marketplaceAddress:string; productId:bigint; priceNano:bigint;
  buyerAddress:string; walletChain:string; nowSeconds:number; anchorMicros?:string;
}){
  const {intent,marketplaceAddress,productId,priceNano,buyerAddress,walletChain,nowSeconds}=input;
  if(intent.success!==true||intent.chain_version!=="v4-mainnet"||intent.network!=="mainnet"||
     intent.checkout_enabled!==true||intent.maySign!==false||intent.mayBroadcast!==false||
     typeof intent.intent_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(intent.intent_id)||
     intent.marketplace_raw!==Address.parse(marketplaceAddress).toRawString().toLowerCase()||
     intent.product_id!==productId.toString()||
     intent.buyer_wallet_raw!==Address.parse(buyerAddress).toRawString().toLowerCase()||
     intent.price_nano!==priceNano.toString()||intent.reserve_nano!=="200000000"||
     typeof intent.query_id!=="string"||!/^[1-9][0-9]{0,19}$/.test(intent.query_id)||
     typeof intent.deadline_seconds!=="number")throw Error("V4 wallet payment intent not authorized");
  const quote=prepareMarketplaceV3MainnetQuote({marketplaceAddress,productId,priceNano,
    queryId:BigInt(intent.query_id),deadlineSeconds:intent.deadline_seconds,nowSeconds});
  if(!input.anchorMicros||input.anchorMicros==="0"){
    if(intent.signed_payload!=null)throw Error("Unexpected anchored payload");
    return buildMarketplaceV3MainnetWalletRequest({quote,expectedMarketplaceAddress:marketplaceAddress,buyerAddress,walletChain,nowSeconds});
  }
  if(walletChain!=="-239"||typeof intent.signed_payload!=="string"||intent.signed_payload.length>2048)throw Error("Missing signed V4 quote");
  const body=Cell.fromBase64(intent.signed_payload).beginParse();
  if(body.loadUint(32)!==0x71b0020D||body.loadUintBig(64)!==productId||body.loadCoins()!==priceNano||body.loadUintBig(64)!==quote.queryId||body.loadUint(32)!==quote.deadline)throw Error("Signed payment mismatch");
  const q=body.loadRef().beginParse(),sig=body.loadRef().beginParse();body.endParse();
  if(q.loadUint(32)!==0x56345131||q.loadInt(32)!==-239||!q.loadAddress().equals(Address.parse(marketplaceAddress))||!q.loadAddress().equals(Address.parse(buyerAddress))||q.loadUintBig(64)!==productId||q.loadUintBig(64)!==BigInt(input.anchorMicros))throw Error("Signed quote identity mismatch");
  const expiry=q.loadUint(32);
  if(q.loadUintBig(64)!==quote.queryId||q.loadUint(32)!==quote.deadline)throw Error("Signed quote query mismatch");
  const rate=q.loadUintBig(64),observed=q.loadUint(32),fee=q.loadUint(16);q.endParse();
  if(sig.remainingBits!==512||sig.remainingRefs!==0||observed>nowSeconds||quote.deadline>observed+90||(expiry!==0&&expiry<=quote.deadline)||fee>500||quoteAnchorNano(input.anchorMicros,rate.toString())!==priceNano)throw Error("Invalid signed quote price or validity");
  return {network:MARKETPLACE_V3_MAINNET_CHAIN,from:Address.parse(buyerAddress).toRawString(),validUntil:quote.deadline,messages:[{address:quote.address,amount:quote.totalNano.toString(),payload:intent.signed_payload}]};
}
