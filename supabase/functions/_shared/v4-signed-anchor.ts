import {Address,beginCell} from "npm:@ton/core@0.63.1";
import {keyPairFromSeed,sign,signVerify} from "npm:@ton/crypto@3.3.0";
import {Buffer} from "node:buffer";
import {quoteAnchorNano} from "./marketplace-v4-sale-terms.ts";
export type AnchorQuote={network:-3|-239;marketplace:string;buyer:string;productId:bigint;anchorMicros:bigint;listingExpiry:number;queryId:bigint;deadline:number;rateMicros:bigint;observedAt:number;feeBps:number};
const U64=(1n<<64n)-1n;
export function buildSignedAnchor(q:AnchorQuote,seed:Uint8Array,expectedKey:bigint,now:number){
 const market=Address.parse(q.marketplace),buyer=Address.parse(q.buyer);
 if(![-3,-239].includes(q.network)||market.workChain!==0||buyer.workChain!==0||market.equals(buyer)||
 q.productId<1n||q.productId>U64||q.queryId<1n||q.queryId>U64||q.anchorMicros<1n||q.anchorMicros>1000000000000000n||
 ![q.listingExpiry,q.deadline,q.observedAt,now,q.feeBps].every(Number.isSafeInteger)||q.listingExpiry<0||q.listingExpiry>0xffffffff||
 (q.listingExpiry!==0&&q.listingExpiry<=q.deadline)||q.observedAt<1||q.observedAt>now||q.observedAt>0xffffffff-90||q.deadline<=now+15||
 q.deadline>q.observedAt+90||q.feeBps<0||q.feeBps>500||seed.length!==32||expectedKey<=0n)throw Error("Invalid anchored quote");
 const price=quoteAnchorNano(q.anchorMicros.toString(),q.rateMicros.toString());
 const key=keyPairFromSeed(Buffer.from(seed));
 if(BigInt("0x"+key.publicKey.toString("hex"))!==expectedKey)throw Error("Quote signer not bound");
 const quote=beginCell().storeUint(0x56345131,32).storeInt(q.network,32).storeAddress(market).storeAddress(buyer)
 .storeUint(q.productId,64).storeUint(q.anchorMicros,64).storeUint(q.listingExpiry,32).storeUint(q.queryId,64)
 .storeUint(q.deadline,32).storeUint(q.rateMicros,64).storeUint(q.observedAt,32).storeUint(q.feeBps,16).endCell();
 const sig=sign(quote.hash(),key.secretKey);
 if(!signVerify(quote.hash(),sig,key.publicKey))throw Error("Quote signature unavailable");
 const payload=beginCell().storeUint(0x71b0020D,32).storeUint(q.productId,64).storeCoins(price).storeUint(q.queryId,64).storeUint(q.deadline,32)
 .storeRef(quote).storeRef(beginCell().storeBuffer(sig).endCell()).endCell().toBoc().toString("base64");
 return {payload,price};
}
