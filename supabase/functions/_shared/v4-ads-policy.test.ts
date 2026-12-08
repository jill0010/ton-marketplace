import {languages,safeTarget,amountNano,matchesLanguage} from "./v4-ads-policy.ts";
function assert(x:boolean){if(!x)throw Error("Assertion failed")}
function rejects(f:()=>unknown){let ok=false;try{f()}catch{ok=true}assert(ok)}
Deno.test("strict language targeting has no fallback",()=>{assert(matchesLanguage(languages(["zh","ru"]),"zh"));assert(!matchesLanguage(["zh"],"zh-TW"));rejects(()=>languages([]));rejects(()=>languages(["en","en"]));rejects(()=>languages(["all"]));});
Deno.test("only safe external HTTPS syntax or explicit official local routes",()=>{assert(safeTarget("https://t.me/example")==="https://t.me/example");assert(safeTarget("/ads",true)==="/ads");for(const u of ["javascript:alert(1)","http://example.com","https://a:b@example.com","//example.com","/ads","https://127.0.0.1","https://foo.local"])rejects(()=>safeTarget(u));});
Deno.test("credit amounts are exact integer nanoTON",()=>{assert(amountNano("1000000000")==="1000000000");for(const n of [1,"0","-1","1.1","1e9","1000000000000001"])rejects(()=>amountNano(n));});

import {adsTransferText,adsSignDigest,verifyAdsTransfer,ADS_SIGN_DOMAIN} from "./v4-ads-policy.ts";
import {Cell,beginCell,contractAddress,storeStateInit} from "npm:@ton/core@0.63.1";
import {Buffer} from "node:buffer";
Deno.test("signed credit transfer binds intent, signer, domain, expiry and payload",async()=>{
 const pair=await crypto.subtle.generateKey({name:"Ed25519"},true,["sign","verify"]) as CryptoKeyPair;
 const key=Buffer.from(await crypto.subtle.exportKey("raw",pair.publicKey));
 const code=Cell.fromBase64("te6cckEBAQEARAAAhP8AIN2k8mCBAgDXGCDXCx/tRNDTH9P/0VESuvKhIvkBVBBE+RDyovgAAdMfMSDXSpbTB9QC+wDe0aTIyx/L/8ntVEH98Ik=");
 const init={code,data:beginCell().storeUint(0,32).storeBuffer(key).endCell()};
 const state=beginCell().store(storeStateInit(init)).endCell().toBoc().toString("base64");
 const now=1800000000;
 const intent={id:"f1111111-1111-4111-8111-111111111111",actor:"a1111111-1111-4111-8111-111111111111",from:contractAddress(0,init).toRawString(),to:"0:"+"a".repeat(64),amount:"1000000000",expires:now+180};
 const text=adsTransferText(intent),digest=await adsSignDigest(intent.from,ADS_SIGN_DOMAIN,now,text);
 const signature=Buffer.from(await crypto.subtle.sign({name:"Ed25519"},pair.privateKey,digest)).toString("base64");
 const proof={address:intent.from,domain:ADS_SIGN_DOMAIN,timestamp:now,payload:{type:"text",text},signature};
 assert(/^[a-f0-9]{64}$/.test(await verifyAdsTransfer(intent,proof,state,now)));
 async function reject(p:Promise<unknown>){let rejected=false;try{await p}catch{rejected=true}assert(rejected)}
 await reject(verifyAdsTransfer({...intent,amount:"2000000000"},proof,state,now));
 await reject(verifyAdsTransfer({...intent,to:"0:"+"b".repeat(64)},proof,state,now));
 await reject(verifyAdsTransfer({...intent,actor:crypto.randomUUID()},proof,state,now));
 await reject(verifyAdsTransfer(intent,{...proof,domain:"evil.example"},state,now));
 await reject(verifyAdsTransfer(intent,proof,state,now+181));
 await reject(verifyAdsTransfer(intent,{...proof,signature:Buffer.alloc(64).toString("base64")},state,now));
});
