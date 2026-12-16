// P3.4 offline TonConnect request model. No SDK send, network or authorization.
import {Address,Cell,Dictionary} from "@ton/core";
import type {useTonConnectUI} from "@tonconnect/ui-react";
type SdkRequest=Parameters<ReturnType<typeof useTonConnectUI>[0]["sendTransaction"]>[0];
export type FixtureRequest={network:"-3";from:string;validUntil:number;messages:[{address:string;amount:string;payload:string}]};
export type FixtureReview={fixtureOnly:true;paymentEnabled:false;mayBroadcast:false;reviewId:string;admission:string;buyerWallet:string;termsHash:string;quoteHash:string;bodyHash:string;recipientCommitment:string;priceNano:string;reserveNano:"200000000";payUntil:number;validators:readonly string[]};
export type FixtureWallet={address:string;chain:string;verifiedAddress:string;verifiedNetwork:string;proofExpiresAt:number};
const need=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const raw=/^0:[a-f0-9]{64}$/;
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const nonzero=(x:string)=>typeof x==="string"&&hex.test(x)&&!/^0+$/.test(x);
const hash=(c:Cell)=>c.hash().toString("hex");
const bytes=(x:string)=>Uint8Array.from(x.match(/../g)!.map(n=>parseInt(n,16)));
const address=(x:string)=>{need(typeof x==="string"&&raw.test(x)&&!x.endsWith(":"+"0".repeat(64)),"Canonical address required");return Address.parseRaw(x)};
const integer=(x:string)=>{need(typeof x==="string"&&/^[1-9][0-9]{0,17}$/.test(x),"Invalid price");return BigInt(x)};
function sameWallet(w:FixtureWallet|null,r:FixtureReview,now:number){
 need(w&&w.chain==="-3"&&w.verifiedNetwork==="-3"&&w.address===r.buyerWallet&&w.verifiedAddress===r.buyerWallet&&Number.isSafeInteger(w.proofExpiresAt)&&w.proofExpiresAt>=r.payUntil&&w.proofExpiresAt>now,"Wallet verification mismatch");
}
function time(r:FixtureReview,now:number){
 need(Number.isSafeInteger(now)&&now>0&&Number.isSafeInteger(r.payUntil)&&r.payUntil>now&&r.payUntil<=now+30,"Expired or excessive quote lifetime");
}
// Trust roots are reviewed fixture inputs, never arbitrary customer data.
export async function buildFixtureTonConnectRequest(r:FixtureReview,bodyBoc:string,wallet:FixtureWallet|null,now:number):Promise<FixtureRequest>{
 need(r?.fixtureOnly===true&&r.paymentEnabled===false&&r.mayBroadcast===false&&uuid.test(r.reviewId)&&r.reviewId.replaceAll("-","")!=="0".repeat(32),"Disabled fixture required");
 time(r,now);sameWallet(wallet,r,now);
 const dest=address(r.admission),buyer=address(r.buyerWallet);
 need(!dest.equals(buyer)&&r.reserveNano==="200000000"&&[r.termsHash,r.quoteHash,r.bodyHash,r.recipientCommitment].every(nonzero),"Invalid reviewed fields");
 need(Array.isArray(r.validators)&&r.validators.length===3&&r.validators.every(nonzero)&&new Set(r.validators).size===3,"Invalid quorum keys");
 const amount=integer(r.priceNano)+200000000n;
 need(typeof bodyBoc==="string"&&bodyBoc.length<=8192&&/^[A-Za-z0-9+/]+={0,2}$/.test(bodyBoc),"Invalid BOC");
 const body=Cell.fromBase64(bodyBoc);
 need(!body.isExotic&&hash(body)===r.bodyHash,"Body hash mismatch");
 const b=body.beginParse();need(b.loadUint(32)===0x43410102,"Wrong funding opcode");
 const quote=b.loadRef(),bundle=b.loadRef();b.endParse();
 need(!quote.isExotic&&!bundle.isExotic&&hash(quote)===r.quoteHash,"Quote hash mismatch");
 const q=quote.beginParse();
 need(q.loadUint(32)===0x43415131&&q.loadInt(32)===-3&&q.loadAddress().equals(dest),"Wrong quote domain or destination");
 need(q.loadUintBig(256)===BigInt("0x"+r.termsHash)&&q.loadUintBig(128)===BigInt("0x"+r.reviewId.replaceAll("-",""))&&q.loadUintBig(64)===BigInt(r.payUntil),"Quote binding mismatch");
 const parties=q.loadRef();q.endParse();need(!parties.isExotic,"Invalid parties cell");
 const p=parties.beginParse();need(p.loadAddress().equals(buyer)&&p.loadUintBig(256)===BigInt("0x"+r.recipientCommitment)&&p.loadCoins()===amount,"Quote parties or amount mismatch");p.endParse();
 const s=bundle.beginParse(),signatures=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());s.endParse();
 need(signatures.size===3,"Missing quorum");
 for(let i=0;i<3;i++){
  const c=signatures.get(i);need(c&&!c.isExotic&&c.bits.length===512&&c.refs.length===0,"Malformed signature");
  const key=await crypto.subtle.importKey("raw",bytes(r.validators[i]),"Ed25519",false,["verify"]);
  const sig=Uint8Array.from(c!.beginParse().loadBuffer(64));
  need(await crypto.subtle.verify("Ed25519",key,sig,Uint8Array.from(quote.hash())),"Invalid signature");
 }
 const request:FixtureRequest={network:"-3",from:buyer.toRawString(),validUntil:r.payUntil,messages:[{address:dest.toString({testOnly:true,bounceable:true}),amount:amount.toString(),payload:body.toBoc().toString("base64")}]};
 const sdkCompatible:SdkRequest=request;void sdkCompatible;
 return request;
}
export type MockOutcome="wallet_response"|"wallet_rejected"|"outcome_unknown";
export type MockResult={state:MockOutcome;paymentConfirmed:false;mayRetry:false;mayBroadcast:false};
export type AttemptJournal={claim:(key:string)=>Promise<boolean>};
export function createFixturePaymentSimulator(deps:{wallet:()=>FixtureWallet|null;now:()=>number;journal:AttemptJournal;simulate:(request:FixtureRequest)=>Promise<"accepted"|"rejected">}){
 let flight=false;
 return async(r:FixtureReview,bodyBoc:string):Promise<MockResult>=>{
  need(!flight,"Payment attempt in progress");flight=true;
  try{
   const req=await buildFixtureTonConnectRequest(r,bodyBoc,deps.wallet(),deps.now());
   time(r,deps.now());sameWallet(deps.wallet(),r,deps.now());
   need(await deps.journal.claim("offchain-fixture:"+r.reviewId)===true,"Prior attempt or journal unavailable");
   time(r,deps.now());sameWallet(deps.wallet(),r,deps.now());
   try{const outcome=await deps.simulate(req);return {state:outcome==="accepted"?"wallet_response":outcome==="rejected"?"wallet_rejected":"outcome_unknown",paymentConfirmed:false,mayRetry:false,mayBroadcast:false}}
   catch{return {state:"outcome_unknown",paymentConfirmed:false,mayRetry:false,mayBroadcast:false}}
  }finally{flight=false}
 };
}
