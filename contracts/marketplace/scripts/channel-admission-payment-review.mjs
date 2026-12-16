// P3.3 offline candidate serialization and public-signature verification.
// No private-key loading, network, wallet, signer service or authorization.
import {Address,Cell,beginCell} from "@ton/core";
import {createHmac} from "node:crypto";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
import {deriveAdmissionIdentity,reviewAdmissionRegistry} from "./channel-admission-registry.mjs";
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const raw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x)&&x!=="0:"+"0".repeat(64);
const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x.replaceAll("-","")!=="0".repeat(32);
const positive=(x,max)=>{check(typeof x==="string"&&/^[1-9][0-9]{0,19}$/.test(x),"Invalid positive integer");const n=BigInt(x);check(n<=max,"Integer out of range");return n};
const addr=x=>{check(raw(x),"Invalid canonical address");return Address.parseRaw(x)};
const h=x=>{check(hash(x),"Invalid hash");return BigInt("0x"+x)};
const id=x=>{check(uuid(x),"Invalid UUID");return BigInt("0x"+x.replaceAll("-",""))};
const expiry=x=>{check(typeof x==="string"&&Number.isFinite(Date.parse(x)),"Invalid timestamp");return Math.floor(Date.parse(x)/1000)};
const cellHash=c=>c.hash().toString("hex");
const reserve=200000000n,maxPrice=999999999999999999n;
export function admissionTermsCell(t){
 check(t?.networkGlobalId===-3&&t.listed===true&&Number.isInteger(t.feeBps)&&t.feeBps>=0&&t.feeBps<=500&&t.reserveNano==="200000000","Invalid test candidate terms");
 check(t.seller!==t.admission,"Seller equals admission");
 const commercial=beginCell().storeAddress(addr(t.seller)).storeCoins(positive(t.priceNano,maxPrice)).storeCoins(reserve).storeUint(t.feeBps,16).endCell();
 return beginCell().storeUint(0x43414131,32).storeInt(-3,32).storeAddress(addr(t.admission)).storeUint(h(t.assetCommitment),256).storeUint(positive(t.epoch,(1n<<64n)-1n),64).storeBit(true).storeRef(commercial).endCell();
}
export function admissionQuoteCell(q){
 check(q?.networkGlobalId===-3&&Number.isSafeInteger(q.payUntil)&&q.payUntil>0&&q.buyer!==q.admission,"Invalid test candidate quote");
 const amount=positive(q.amountNano,maxPrice+reserve);check(amount>reserve,"Invalid principal");
 const parties=beginCell().storeAddress(addr(q.buyer)).storeUint(h(q.recipientCommitment),256).storeCoins(amount).endCell();
 return beginCell().storeUint(0x43415131,32).storeInt(-3,32).storeAddress(addr(q.admission)).storeUint(h(q.termsHash),256).storeUint(id(q.orderId),128).storeUint(q.payUntil,64).storeRef(parties).endCell();
}
// Every input is an offline fixture. A caller-provided observation is not proof.
// Reconstruct the exact address from reviewed code/keys and the stable namespace.
export function prepareAdmissionPaymentReview({review,registryRecords,policy,code,namespaceKey,recipientKey,chain,now}){
 check(Number.isSafeInteger(now)&&now>0&&review?.consumedAt===null&&uuid(review.id)&&review.paymentEnabled===false&&review.maySign===false&&review.mayBroadcast===false,"Unconsumed nonpayable review required");
 const s=review.snapshot;
 check(s&&s.registry_network===-3&&s.payment_enabled===false&&s.may_broadcast===false&&uuid(s.intent_id)&&uuid(s.purchase_epoch)&&uuid(s.policy_revision)&&uuid(s.buyer_session)&&uuid(s.recipient_session),"Invalid private review snapshot");
 check(/^[1-9][0-9]{0,19}$/.test(s.buyer_id??"")&&/^[1-9][0-9]{0,19}$/.test(s.seller_id??"")&&/^[1-9][0-9]{0,19}$/.test(s.recipient_id??"")&&s.buyer_id!==s.seller_id&&s.recipient_id!==s.seller_id&&s.buyer_wallet!==s.seller_wallet&&/^[a-z0-9_]{1,32}$/.test(s.recipient_username??""),"Invalid parties");
 check(Buffer.isBuffer(recipientKey)&&recipientKey.length===32&&recipientKey.some(x=>x!==0)&&Buffer.isBuffer(namespaceKey)&&!recipientKey.equals(namespaceKey),"Separate private recipient commitment key required");
 const observed=expiry(review.observedAt),created=expiry(review.createdAt),deadline=expiry(review.expiresAt);
 check(observed<=created&&created<=now&&now<deadline&&deadline<=observed+30&&deadline<=created+30,"Expired or excessive review lifetime");
 check(deadline<=expiry(s.expires_at)&&deadline<=expiry(s.buyer_wallet_expires_at)&&deadline<=expiry(s.recipient_verified_at)+300&&expiry(s.recipient_verified_at)<=now,"Identity or intent expired");
 const candidate=deriveAdmissionIdentity(s.chat_id,policy,code,namespaceKey);
 check(reviewAdmissionRegistry(candidate,registryRecords).status==="matched","Canonical registry mismatch");
 check(candidate.address===s.admission_address&&candidate.assetCommitment===s.asset_commitment&&candidate.codeHash===s.code_hash&&candidate.dataHash===s.data_hash,"Snapshot registry mismatch");
 check(chain?.networkGlobalId===-3&&chain.admission===candidate.address&&chain.assetCommitment===candidate.assetCommitment&&chain.codeHash===candidate.codeHash&&chain.listed===true&&chain.acceptedPrincipalNano==="0","Unavailable test candidate observation");
 const terms=admissionTermsCell({networkGlobalId:-3,listed:true,admission:candidate.address,assetCommitment:candidate.assetCommitment,epoch:chain.epoch,seller:s.seller_wallet,priceNano:s.price_nano,reserveNano:s.reserve_nano,feeBps:s.fee_bps});
 check(cellHash(terms)===chain.termsHash,"Observed chain terms mismatch");
 // The review UUID becomes an isolated quote/order correlation ID, not a trade.
 // Private recipient identity stays offchain; bind it to this asset and review.
 const recipientCommitment=createHmac("sha256",recipientKey).update(JSON.stringify(["freegment:channel:recipient:v1",candidate.assetCommitment,review.id,s.intent_id,s.recipient_id,s.recipient_username])).digest("hex");
 const amountNano=(positive(s.price_nano,maxPrice)+reserve).toString();
 const quote=admissionQuoteCell({networkGlobalId:-3,admission:candidate.address,termsHash:cellHash(terms),orderId:review.id,payUntil:deadline,buyer:s.buyer_wallet,recipientCommitment,amountNano});
 return {terms,quote,report:Object.freeze({networkGlobalId:-3,reviewId:review.id,intentId:s.intent_id,admission:candidate.address,termsHash:cellHash(terms),quoteHash:cellHash(quote),amountNano,payUntil:deadline,maySign:false,mayBroadcast:false,paymentEnabled:false})};
}
// Reconstruct all fields again at aggregation time; never trust caller keys or BOC.
export function assembleAdmissionPaymentReview(input,prepared,packets){
 const expected=prepareAdmissionPaymentReview(input);
 check(prepared?.terms instanceof Cell&&prepared?.quote instanceof Cell&&cellHash(prepared.terms)===expected.report.termsHash&&cellHash(prepared.quote)===expected.report.quoteHash,"Reviewed quote changed");
 const bundle=aggregateQuorum(expected.quote,input.policy.validators,packets);
 const body=beginCell().storeUint(0x43410102,32).storeRef(expected.quote).storeRef(bundle).endCell();
 // Internal emulator artifact only. No wallet transaction descriptor or transport.
 return {body,report:Object.freeze({...expected.report,bodyHash:cellHash(body),quorumVerified:true,independentEvidenceVerified:false})};
}
