// P3.4 B: nonpayable fixture verification. No wallet transport, signing, or broadcast.
import {Address,Cell,Dictionary,beginCell,contractAddress} from "@ton/core";
type Binding={p_actor:string;p_session:string;p_id:string;p_verified_at:string};
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
const need=(ok:unknown)=>{if(!ok)throw Error("Invalid fixture")};
const hex=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x.replaceAll("-","")!=="0".repeat(32);
const addr=(x:unknown)=>{need(typeof x==="string"&&/^0:[0-9a-f]{64}$/.test(x)&&x!=="0:"+"0".repeat(64));return Address.parseRaw(x as string)};
const h=(x:unknown)=>{need(hex(x));return BigInt("0x"+x)};
const hash=(c:Cell)=>c.hash().toString("hex");
function canonical(x:unknown):string{
 if(x===null||typeof x==="string"||typeof x==="boolean"||Number.isSafeInteger(x))return JSON.stringify(x);
 if(Array.isArray(x))return "["+x.map(canonical).join(",")+"]";
 const v=obj(x);return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
}
const bytes=(x:string)=>Uint8Array.from(x.match(/../g)!.map(n=>parseInt(n,16)));
const digest=async(x:unknown)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(x)))),n=>n.toString(16).padStart(2,"0")).join("");
const cell=(x:unknown,max:number)=>{need(typeof x==="string"&&x.length<=max&&/^[A-Za-z0-9+/]+={0,2}$/.test(x));const c=Cell.fromBase64(x as string);need(!c.isExotic);return c};
const obj=(x:unknown):Record<string,unknown>=>{need(x&&typeof x==="object"&&!Array.isArray(x));return x as Record<string,unknown>};
const pos=(x:unknown,max:bigint)=>{need(typeof x==="string"&&/^[1-9][0-9]{0,19}$/.test(x));const n=BigInt(x as string);need(n<=max);return n};
// The artifact comes from an append-only service-only inbox, not HTTP input.
// Reconstruct the canonical initial data and terms; validator roots are pinned
// by the registered StateInit address and hashes. Fixture evidence is not live chain proof.
export async function verifyPaymentFixture(value:unknown,review:string,now:number){
 const v=obj(value),q=obj(v.request),s=obj(v.snapshot),a=obj(v.artifact);
 need(uuid(review)&&q.reviewId===review&&q.networkGlobalId===-3&&s.registry_network===-3&&s.payment_enabled===false&&s.may_broadcast===false&&a.fixtureOnly===true);
 need(Object.keys(q).length===7&&["reviewHash","quoteHash","termsHash","anchorHash"].every(k=>hex(q[k])));
 const pay=q.payUntil as number;need(Number.isSafeInteger(now)&&now>0&&Number.isSafeInteger(pay)&&pay>now&&pay<=now+30);
 need(["expires_at","buyer_wallet_expires_at"].every(k=>typeof s[k]==="string"&&Date.parse(s[k] as string)>=pay*1000));
 need(typeof s.recipient_verified_at==="string"&&Date.parse(s.recipient_verified_at)<=now*1000+999&&Date.parse(s.recipient_verified_at)+300000>=pay*1000);
 const code=cell(a.codeBoc,49152),body=cell(a.bodyBoc,8192),keys=a.validators;
 need(Array.isArray(keys)&&keys.length===3&&keys.every(hex)&&new Set(keys).size===3);
 const validators=keys as string[],evidence=a.evidenceHashes,packets=a.auditPackets;
 need(Array.isArray(evidence)&&evidence.length===3&&evidence.every(hex)&&new Set(evidence).size===3&&Array.isArray(packets)&&packets.length===3);
 const requestDigest=await digest(q);
 for(let i=0;i<3;i++){
  const p=obj((packets as unknown[])[i]),statement=beginCell().storeUint(0x43415331,32).storeUint(i,8).storeUint(h(requestDigest),256).storeUint(h((evidence as unknown[])[i]),256).endCell();
  need(p.index===i&&p.publicKey===validators[i]&&p.statementHash===hash(statement)&&typeof p.signature==="string"&&/^[0-9a-f]{128}$/.test(p.signature));
  const key=await crypto.subtle.importKey("raw",bytes(validators[i]),"Ed25519",false,["verify"]);
  need(await crypto.subtle.verify("Ed25519",key,bytes(p.signature as string),Uint8Array.from(statement.hash())));
 }
 const dict=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 validators.forEach((k,i)=>dict.set(i,h(k)));
 const refunds=beginCell().storeBit(false).storeBit(false).storeBit(false).storeCoins(0).storeCoins(0).storeCoins(0).storeCoins(0).endCell(),empty=beginCell().endCell();
 const data=beginCell().storeUint(h(s.asset_commitment),256).storeInt(-3,32).storeDict(dict).storeUint(0,64).storeBit(false).storeRef(empty).storeRef(empty).storeUint(0,64).storeCoins(0).storeCoins(0).storeUint(0,64).storeRef(refunds).endCell();
 const admission=addr(s.admission_address),buyer=addr(s.buyer_wallet),seller=addr(s.seller_wallet);
 need(hash(code)===s.code_hash&&hash(data)===s.data_hash&&contractAddress(0,{code,data}).equals(admission)&&!buyer.equals(admission)&&!buyer.equals(seller)&&!seller.equals(admission));
 const price=pos(s.price_nano,999999999999999999n),reserve=200000000n,fee=s.fee_bps as number;
 need(s.reserve_nano==="200000000"&&Number.isInteger(fee)&&fee>=0&&fee<=500);
 const commercial=beginCell().storeAddress(seller).storeCoins(price).storeCoins(reserve).storeUint(fee,16).endCell();
 const terms=beginCell().storeUint(0x43414131,32).storeInt(-3,32).storeAddress(admission).storeUint(h(s.asset_commitment),256).storeUint(pos(a.chainEpoch,(1n<<64n)-1n),64).storeBit(true).storeRef(commercial).endCell();
 need(hash(terms)===q.termsHash);
 // Recipient commitment is a trusted fixture input; independent live derivation is still required.
 const parties=beginCell().storeAddress(buyer).storeUint(h(a.recipientCommitment),256).storeCoins(price+reserve).endCell();
 const quote=beginCell().storeUint(0x43415131,32).storeInt(-3,32).storeAddress(admission).storeUint(h(q.termsHash),256).storeUint(BigInt("0x"+review.replaceAll("-","")),128).storeUint(pay,64).storeRef(parties).endCell();
 need(hash(quote)===q.quoteHash&&hash(body)===a.bodyHash);
 const b=body.beginParse();need(b.loadUint(32)===0x43410102);const supplied=b.loadRef(),bundle=b.loadRef();b.endParse();
 need(!supplied.isExotic&&!bundle.isExotic&&hash(supplied)===hash(quote));
 const bs=bundle.beginParse(),signatures=bs.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());bs.endParse();need(signatures.size===3);
 for(let i=0;i<3;i++){
  const c=signatures.get(i);need(c&&!c.isExotic&&c.bits.length===512&&c.refs.length===0);
  const key=await crypto.subtle.importKey("raw",Uint8Array.from(validators[i].match(/../g)!.map(x=>parseInt(x,16))),"Ed25519",false,["verify"]);
  need(await crypto.subtle.verify("Ed25519",key,Uint8Array.from(c!.beginParse().loadBuffer(64)),Uint8Array.from(quote.hash())));
 }
 return {request:q,bodyHash:hash(body),payUntil:pay};
}
const flags={payment_enabled:false,payment_confirmed:false,may_retry:false,may_broadcast:false,fixture_only:true};
const deny=(status:number,code:string)=>({status,body:{success:false,code,...flags}});
export async function claimPaymentFixture(body:Record<string,unknown>,binding:Binding,enabled:boolean,rpc:Rpc,clock=()=>Math.floor(Date.now()/1000)){
 if(!enabled)return deny(503,"OFFCHAIN_FIXTURE_NOT_RELEASED");
 if(body.action!=="claim-offchain-payment-fixture"||Object.keys(body).some(k=>k!=="action"&&k!=="review_id")||!uuid(body.review_id))return deny(400,"OFFCHAIN_INVALID_FIXTURE");
 try{
  const rate=await rpc("v4_offchain_claim_request",{p_id:binding.p_id});
  if(rate.error||rate.data!==true)return deny(429,"OFFCHAIN_RETRY_LATER");
  const args={...binding,p_review:body.review_id};
  const r=await rpc("v4_offchain_read_payment_fixture",args);
  if(r.error||!r.data)return deny(409,"OFFCHAIN_FIXTURE_UNAVAILABLE");
  const verified=await verifyPaymentFixture(r.data,body.review_id,clock());
  if(clock()>=verified.payUntil)return deny(409,"OFFCHAIN_FIXTURE_EXPIRED");
  // SQL rechecks original session, job, snapshot, quorum and expiry atomically.
  const claim=await rpc("v4_offchain_claim_verified_payment_fixture",{...args,p_request:verified.request,p_body_hash:verified.bodyHash});
  if(claim.error||!uuid(claim.data))return deny(409,"OFFCHAIN_FIXTURE_CLAIM_UNAVAILABLE");
  return {status:200,body:{success:true,available:true,attempt_id:claim.data,state:"outcome_unknown",...flags}};
 }catch{return deny(409,"OFFCHAIN_FIXTURE_UNAVAILABLE")}
}
