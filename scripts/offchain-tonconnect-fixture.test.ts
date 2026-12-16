import {Address,beginCell,Dictionary} from "@ton/core";
import {buildFixtureTonConnectRequest,createFixturePaymentSimulator,type FixtureReview,type FixtureWallet} from "../src/lib/offchain-tonconnect-fixture.ts";
function equal(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
async function rejects(fn:()=>Promise<unknown>){let failed=false;try{await fn()}catch{failed=true}if(!failed)throw Error("Unexpected success")}
const now=1700000000,raw=(x:string)=>"0:"+x.repeat(64),reviewId="12345678-1234-1234-1234-000000000005";
async function fixture(){
 const termsHash="1".repeat(64),recipientCommitment="2".repeat(64),admission=raw("a"),buyerWallet=raw("b");
 const parties=beginCell().storeAddress(Address.parseRaw(buyerWallet)).storeUint(BigInt("0x"+recipientCommitment),256).storeCoins(20200000000n).endCell();
 const quote=beginCell().storeUint(0x43415131,32).storeInt(-3,32).storeAddress(Address.parseRaw(admission)).storeUint(BigInt("0x"+termsHash),256).storeUint(BigInt("0x"+reviewId.replaceAll("-","")),128).storeUint(now+20,64).storeRef(parties).endCell();
 const signatures=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.Cell()),validators:string[]=[];
 for(let i=0;i<3;i++){
  const k=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
  validators.push(Array.from(new Uint8Array(await crypto.subtle.exportKey("raw",k.publicKey))).map(x=>x.toString(16).padStart(2,"0")).join(""));
  const signature=new Uint8Array(await crypto.subtle.sign("Ed25519",k.privateKey,Uint8Array.from(quote.hash())));
  const cell=beginCell();for(const n of signature)cell.storeUint(n,8);signatures.set(i,cell.endCell());
 }
 const body=beginCell().storeUint(0x43410102,32).storeRef(quote).storeRef(beginCell().storeDict(signatures).endCell()).endCell();
 const review:FixtureReview={fixtureOnly:true,paymentEnabled:false,mayBroadcast:false,reviewId,admission,buyerWallet,termsHash,quoteHash:quote.hash().toString("hex"),bodyHash:body.hash().toString("hex"),recipientCommitment,priceNano:"20000000000",reserveNano:"200000000",payUntil:now+20,validators};
 const wallet:FixtureWallet={address:buyerWallet,chain:"-3",verifiedAddress:buyerWallet,verifiedNetwork:"-3",proofExpiresAt:now+60};
 return {review,wallet,boc:body.toBoc().toString("base64"),quote,signatures};
}
Deno.test("exact single-message TonConnect fixture and cryptographic quorum",async()=>{
 const f=await fixture(),r=await buildFixtureTonConnectRequest(f.review,f.boc,f.wallet,now);
 equal(r.network,"-3");equal(r.from,f.wallet.address);equal(r.validUntil,now+20);equal(r.messages.length,1);equal(r.messages[0].amount,"20200000000");equal(Address.parse(r.messages[0].address).toRawString(),f.review.admission);equal(Object.keys(r.messages[0]).sort(),["address","amount","payload"]);
});
Deno.test("wrong wallet/network, expired review, changed terms, destination, amount and signature denied",async()=>{
 const f=await fixture();
 for(const w of [null,{...f.wallet,chain:"-239"},{...f.wallet,address:raw("c")},{...f.wallet,verifiedAddress:raw("c")},{...f.wallet,proofExpiresAt:now+1}])await rejects(()=>buildFixtureTonConnectRequest(f.review,f.boc,w,now));
 for(const p of [{admission:raw("c")},{priceNano:"21000000000"},{termsHash:"3".repeat(64)},{recipientCommitment:"3".repeat(64)},{payUntil:now+31},{validators:[...f.review.validators].reverse()}])await rejects(()=>buildFixtureTonConnectRequest({...f.review,...p},f.boc,f.wallet,now));
 await rejects(()=>buildFixtureTonConnectRequest(f.review,f.boc,f.wallet,now+20));
 f.signatures.delete(2);
 const body=beginCell().storeUint(0x43410102,32).storeRef(f.quote).storeRef(beginCell().storeDict(f.signatures).endCell()).endCell();
 await rejects(()=>buildFixtureTonConnectRequest({...f.review,bodyHash:body.hash().toString("hex")},body.toBoc().toString("base64"),f.wallet,now));
});
Deno.test("wallet response, rejection and exception are never confirmed; claims prevent retries",async()=>{
 const f=await fixture();
 for(const mode of ["accepted","rejected","error"] as const){
  const keys=new Set<string>();let sends=0;
  const deps={wallet:()=>f.wallet,now:()=>now,journal:{claim:async(k:string)=>{if(keys.has(k))return false;keys.add(k);return true}},simulate:async()=>{sends++;if(mode==="error")throw Error("bridge");return mode}};
  const run=createFixturePaymentSimulator(deps),r=await run(f.review,f.boc);
  equal(r.state,mode==="accepted"?"wallet_response":mode==="rejected"?"wallet_rejected":"outcome_unknown");equal(r.paymentConfirmed,false);equal(r.mayRetry,false);equal(r.mayBroadcast,false);
  await rejects(()=>createFixturePaymentSimulator(deps)(f.review,f.boc));equal(sends,1);
 }
});
Deno.test("double click, wallet change or expiration during claim and unavailable journal fail closed",async()=>{
 const f=await fixture();let sends=0;
 const deps={wallet:()=>f.wallet,now:()=>now,journal:{claim:async()=>true},simulate:async()=>{sends++;return "accepted" as const}};
 const run=createFixturePaymentSimulator(deps);const pending=run(f.review,f.boc);await rejects(()=>run(f.review,f.boc));await pending;equal(sends,1);
 let w:FixtureWallet|null=f.wallet;let clock=now;
 await rejects(()=>createFixturePaymentSimulator({...deps,wallet:()=>w,journal:{claim:async()=>{w=null;return true}}})(f.review,f.boc));
 await rejects(()=>createFixturePaymentSimulator({...deps,now:()=>clock,journal:{claim:async()=>{clock=now+20;return true}}})(f.review,f.boc));
 await rejects(()=>createFixturePaymentSimulator({...deps,journal:{claim:async()=>false}})(f.review,f.boc));equal(sends,1);
});
