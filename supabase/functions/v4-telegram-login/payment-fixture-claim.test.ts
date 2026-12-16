import {Address,beginCell,Dictionary,contractAddress,Cell} from "@ton/core";
import {claimPaymentFixture,verifyPaymentFixture} from "./payment-fixture-claim.ts";
const now=1700000000,review="10000000-0000-4000-8000-000000000001",attempt="10000000-0000-4000-8000-000000000002",binding={p_actor:"actor",p_session:"session",p_id:"123",p_verified_at:"verified"};
const input={action:"claim-offchain-payment-fixture",review_id:review};
const hash=(c:Cell)=>c.hash().toString("hex"),boc=(c:Cell)=>c.toBoc().toString("base64"),h=(x:string)=>BigInt("0x"+x);
const eq=(a:unknown,b:unknown)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))};
async function fixture(){
 const keys:CryptoKeyPair[]=[],validators:string[]=[];
 for(let i=0;i<3;i++){const k=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;keys.push(k);validators.push(Array.from(new Uint8Array(await crypto.subtle.exportKey("raw",k.publicKey))).map(x=>x.toString(16).padStart(2,"0")).join(""))}
 const dict=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));validators.forEach((k,i)=>dict.set(i,h(k)));
 const commitment="a".repeat(64),recipient="b".repeat(64),empty=beginCell().endCell(),code=beginCell().storeUint(123,16).endCell();
 const refunds=beginCell().storeBit(false).storeBit(false).storeBit(false).storeCoins(0).storeCoins(0).storeCoins(0).storeCoins(0).endCell();
 const data=beginCell().storeUint(h(commitment),256).storeInt(-3,32).storeDict(dict).storeUint(0,64).storeBit(false).storeRef(empty).storeRef(empty).storeUint(0,64).storeCoins(0).storeCoins(0).storeUint(0,64).storeRef(refunds).endCell();
 const admission=contractAddress(0,{code,data}),buyer=Address.parseRaw("0:"+"c".repeat(64)),seller=Address.parseRaw("0:"+"d".repeat(64)),pay=now+20;
 const commercial=beginCell().storeAddress(seller).storeCoins(20000000000n).storeCoins(200000000n).storeUint(500,16).endCell();
 const terms=beginCell().storeUint(0x43414131,32).storeInt(-3,32).storeAddress(admission).storeUint(h(commitment),256).storeUint(1,64).storeBit(true).storeRef(commercial).endCell();
 const parties=beginCell().storeAddress(buyer).storeUint(h(recipient),256).storeCoins(20200000000n).endCell();
 const quote=beginCell().storeUint(0x43415131,32).storeInt(-3,32).storeAddress(admission).storeUint(h(hash(terms)),256).storeUint(h(review.replaceAll("-","")),128).storeUint(pay,64).storeRef(parties).endCell();
 const sigs=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());
 for(let i=0;i<3;i++){const sig=new Uint8Array(await crypto.subtle.sign("Ed25519",keys[i].privateKey,Uint8Array.from(quote.hash())));const c=beginCell();for(const x of sig)c.storeUint(x,8);sigs.set(i,c.endCell())}
 const body=beginCell().storeUint(0x43410102,32).storeRef(quote).storeRef(beginCell().storeDict(sigs).endCell()).endCell();
 const request={networkGlobalId:-3,reviewId:review,reviewHash:"1".repeat(64),quoteHash:hash(quote),termsHash:hash(terms),anchorHash:"2".repeat(64),payUntil:pay};
 const sorted=JSON.stringify(Object.fromEntries(Object.entries(request).sort(([a],[b])=>a<b?-1:a>b?1:0)));
 const toHex=(x:ArrayBuffer)=>Array.from(new Uint8Array(x),n=>n.toString(16).padStart(2,"0")).join("");
 const requestDigest=toHex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(sorted))),evidenceHashes=["3","4","5"].map(x=>x.repeat(64)),auditPackets=[];
 for(let i=0;i<3;i++){const audit=beginCell().storeUint(0x43415331,32).storeUint(i,8).storeUint(h(requestDigest),256).storeUint(h(evidenceHashes[i]),256).endCell();auditPackets.push({index:i,publicKey:validators[i],statementHash:hash(audit),signature:toHex(await crypto.subtle.sign("Ed25519",keys[i].privateKey,Uint8Array.from(audit.hash())))})}
 return {request,snapshot:{registry_network:-3,payment_enabled:false,may_broadcast:false,expires_at:new Date((now+60)*1000).toISOString(),buyer_wallet_expires_at:new Date((now+60)*1000).toISOString(),recipient_verified_at:new Date(now*1000).toISOString(),asset_commitment:commitment,admission_address:admission.toRawString(),code_hash:hash(code),data_hash:hash(data),buyer_wallet:buyer.toRawString(),seller_wallet:seller.toRawString(),price_nano:"20000000000",reserve_nano:"200000000",fee_bps:500},artifact:{fixtureOnly:true,codeBoc:boc(code),bodyBoc:boc(body),bodyHash:hash(body),validators,recipientCommitment:recipient,chainEpoch:"1",evidenceHashes,auditPackets}};
}
Deno.test("server reconstructs canonical StateInit, terms and exact three signatures",async()=>{
 const f=await fixture();eq((await verifyPaymentFixture(f,review,now)).bodyHash,f.artifact.bodyHash);
 for(const patch of [{...f,artifact:{...f.artifact,auditPackets:f.artifact.auditPackets.slice(0,2)}},{...f,artifact:{...f.artifact,evidenceHashes:[...f.artifact.evidenceHashes].reverse()}},{...f,artifact:{...f.artifact,auditPackets:[{...f.artifact.auditPackets[0],signature:"0".repeat(128)},...f.artifact.auditPackets.slice(1)]}},{...f,artifact:{...f.artifact,validators:[...f.artifact.validators].reverse()}},{...f,snapshot:{...f.snapshot,price_nano:"1"}},{...f,request:{...f.request,networkGlobalId:-239}},{...f,artifact:{...f.artifact,recipientCommitment:"e".repeat(64)}},{...f,artifact:{...f.artifact,bodyBoc:"AAAA"}}]){
  let denied=false;try{await verifyPaymentFixture(patch,review,now)}catch{denied=true}if(!denied)throw Error("Tampered fixture accepted");
 }
});
Deno.test("default-off and browser payload denied, verified claim only, never returns BOC",async()=>{
 const f=await fixture();let count=0;
 const rpc=async(name:string,args:Record<string,unknown>)=>{count++;if(name==="v4_offchain_claim_request")return {data:true,error:null};if(name==="v4_offchain_read_payment_fixture"){eq(args,{...binding,p_review:review});return {data:f,error:null}}eq(name,"v4_offchain_claim_verified_payment_fixture");eq(args,{...binding,p_review:review,p_request:f.request,p_body_hash:f.artifact.bodyHash});return {data:attempt,error:null}};
 eq((await claimPaymentFixture(input,binding,false,rpc,()=>now)).status,503);
 eq((await claimPaymentFixture({...input,bodyBoc:"AAAA"},binding,true,rpc,()=>now)).status,400);eq(count,0);
 const r=await claimPaymentFixture(input,binding,true,rpc,()=>now);eq(r.status,200);eq(count,3);eq(r.body,{success:true,available:true,attempt_id:attempt,state:"outcome_unknown",payment_enabled:false,payment_confirmed:false,may_retry:false,may_broadcast:false,fixture_only:true});
});
