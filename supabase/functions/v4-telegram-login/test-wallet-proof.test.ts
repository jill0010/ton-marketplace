import {Buffer} from "node:buffer";
import {Cell,beginCell,storeStateInit,contractAddress} from "@ton/core";
// Canonical V4R2 contract BOC from ton-org/ton src/wallets/v4/WalletContractV4.ts.
// Copyright (c) Whales Corp. MIT license: https://github.com/ton-org/ton/blob/main/LICENSE
const walletCode=Cell.fromBase64("te6ccgECFAEAAtQAART/APSkE/S88sgLAQIBIAIDAgFIBAUE+PKDCNcYINMf0x/THwL4I7vyZO1E0NMf0x/T//QE0VFDuvKhUVG68qIF+QFUEGT5EPKj+AAkpMjLH1JAyx9SMMv/UhD0AMntVPgPAdMHIcAAn2xRkyDXSpbTB9QC+wDoMOAhwAHjACHAAuMAAcADkTDjDQOkyMsfEssfy/8QERITAubQAdDTAyFxsJJfBOAi10nBIJJfBOAC0x8hghBwbHVnvSKCEGRzdHK9sJJfBeAD+kAwIPpEAcjKB8v/ydDtRNCBAUDXIfQEMFyBAQj0Cm+hMbOSXwfgBdM/yCWCEHBsdWe6kjgw4w0DghBkc3RyupJfBuMNBgcCASAICQB4AfoA9AQw+CdvIjBQCqEhvvLgUIIQcGx1Z4MesXCAGFAEywUmzxZY+gIZ9ADLaRfLH1Jgyz8gyYBA+wAGAIpQBIEBCPRZMO1E0IEBQNcgyAHPFvQAye1UAXKwjiOCEGRzdHKDHrFwgBhQBcsFUAPPFiP6AhPLassfyz/JgED7AJJfA+ICASAKCwBZvSQrb2omhAgKBrkPoCGEcNQICEekk30pkQzmkD6f+YN4EoAbeBAUiYcVnzGEAgFYDA0AEbjJftRNDXCx+AA9sp37UTQgQFA1yH0BDACyMoHy//J0AGBAQj0Cm+hMYAIBIA4PABmtznaiaEAga5Drhf/AABmvHfaiaEAQa5DrhY/AAG7SB/oA1NQi+QAFyMoHFcv/ydB3dIAYyMsFywIizxZQBfoCFMtrEszMyXP7AMhAFIEBCPRR8qcCAHCBAQjXGPoA0z/IVCBHgQEI9FHyp4IQbm90ZXB0gBjIywXLAlAGzxZQBPoCFMtqEssfyz/Jc/sAAgBsgQEI1xj6ANM/MFIkgQEI9Fnyp4IQZHN0cnB0gBjIywXLAlAFzxZQA/oCE8tqyx8Syz/Jc/sAAAr0AMntVA==");
import {checkTestnetWalletAccount} from "./test-wallet-account.ts";
import {verifyIsolatedTonProof,testWalletProofAction} from "./test-wallet-proof.ts";
const now=1700000000,payload="offchain-test-v1:"+"a".repeat(64),binding={p_actor:"actor",p_session:"session",p_id:"123",p_verified_at:"verified"};
const sha=async(x:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",Uint8Array.from(x)));
async function fixture(){
 const key=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 const publicKey=Buffer.from(await crypto.subtle.exportKey("raw",key.publicKey));
 const init={code:walletCode,data:beginCell().storeUint(0,32).storeUint(698983191,32).storeBuffer(publicKey).storeBit(false).endCell()};
 const w={init,address:contractAddress(0,init)};
 const wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8);dl.writeUInt32LE(13);ts.writeBigUInt64LE(BigInt(now));
 const digest=await sha(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect"),await sha(Buffer.concat([Buffer.from("ton-proof-item-v2/"),wc,w.address.hash,dl,Buffer.from("freegment.com"),ts,Buffer.from(payload)]))]));
 const signature=Buffer.from(await crypto.subtle.sign("Ed25519",key.privateKey,digest)).toString("base64");
 return {network:"-3",address:w.address.toRawString(),public_key:publicKey.toString("hex"),state_init:beginCell().store(storeStateInit(w.init)).endCell().toBoc().toString("base64"),proof:{domain:{value:"freegment.com",lengthBytes:13},payload,timestamp:now,signature}};
}
Deno.test("isolated V4R2 proof binds key, address, domain, nonce and freshness",async()=>{
 const f=await fixture();if((await verifyIsolatedTonProof(f,now)).wallet!==f.address)throw Error("Proof mismatch");
 for(const x of [{...f,network:"-239"},{...f,address:"0:"+"b".repeat(64)},{...f,public_key:"b".repeat(64)},{...f,proof:{...f.proof,payload:"b".repeat(64)}},{...f,proof:{...f.proof,domain:{value:"wrong.example",lengthBytes:13}}},{...f,proof:{...f.proof,signature:"A".repeat(88)}}]){
  let failed=false;try{await verifyIsolatedTonProof(x,now)}catch{failed=true}if(!failed)throw Error("Invalid proof accepted");
 }
 let failed=false;try{await verifyIsolatedTonProof(f,now+121)}catch{failed=true}if(!failed)throw Error("Expired proof accepted");
});
Deno.test("proof issue defaults off and uses server binding",async()=>{
 let calls=0;const rpc=async(name:string,args:Record<string,unknown>)=>{calls++;if(name==="v4_offchain_claim_request")return {data:true,error:null};if(name!=="v4_offchain_issue_test_wallet_challenge"||args.p_actor!==binding.p_actor||typeof args.p_payload!=="string")throw Error("Binding mismatch");return {data:true,error:null}};
 const body={action:"issue-offchain-test-wallet-proof"};
 if((await testWalletProofAction(body,binding,false,rpc)).status!==503||calls!==0)throw Error("Default off failed");
 if((await testWalletProofAction(body,binding,true,rpc)).status!==200||Number(calls)!==2)throw Error("Challenge failed");
});

Deno.test("dual testnet account observations reject missing, wrong key, stale and conflicting state",async()=>{
 const f=await fixture(),data=beginCell().storeUint(3,32).storeUint(698983191,32).storeBuffer(Buffer.from(f.public_key,"hex")).storeBit(false).endCell();
 const center={ok:true,result:{state:"active",sync_utime:Math.floor(Date.now()/1000),code:walletCode.toBoc().toString("base64"),data:data.toBoc().toString("base64")}};
 const api={address:f.address,status:"active",code:walletCode.toBoc().toString("hex"),data:data.toBoc().toString("hex")};
 const calls:string[]=[];
 const read=(a:unknown,b:unknown):typeof fetch=>async(input,init)=>{const url=String(input);calls.push(url);if(init?.method!=="GET"||init.redirect!=="error")throw Error("Unsafe transport");return Response.json(url.startsWith("https://testnet.toncenter.com/")?a:b)};
 if(!await checkTestnetWalletAccount(f.address,f.public_key,698983191,read(center,api)))throw Error("Matching active accounts rejected");
 if(calls.length!==2||!calls.some(x=>x.startsWith("https://testnet.tonapi.io/")))throw Error("Missing independent read");
 for(const [a,b] of [[center,{...api,status:"uninit"}],[center,{...api,address:"0:"+"1".repeat(64)}],[{...center,result:{...center.result,sync_utime:1}},api],[center,{...api,data:beginCell().storeUint(4,32).storeUint(698983191,32).storeBuffer(Buffer.from(f.public_key,"hex")).storeBit(false).endCell().toBoc().toString("hex")}]]){
  if(await checkTestnetWalletAccount(f.address,f.public_key,698983191,read(a,b)))throw Error("Unsafe account accepted");
 }
});
Deno.test("proof endpoint never consumes challenge until independent account observations pass",async()=>{
 const f=await fixture();let consumed=0;
 const rpc=async(name:string,args:Record<string,unknown>)=>{if(name==="v4_offchain_claim_request")return {data:true,error:null};if(name!=="v4_offchain_consume_test_wallet_challenge"||args.p_wallet!==f.address)throw Error("Unexpected RPC");consumed++;return {data:consumed===1,error:null}};
 const body={...f,action:"verify-offchain-test-wallet-proof"};
 if((await testWalletProofAction(body,binding,true,rpc,async()=>false,()=>now)).status!==409||consumed!==0)throw Error("Unobserved proof consumed");
 const ok=await testWalletProofAction(body,binding,true,rpc,async()=>true,()=>now);
 if(ok.status!==200||Number(consumed)!==1||ok.body.payment_enabled!==false||ok.body.may_broadcast!==false)throw Error("Unsafe proof result");
 if((await testWalletProofAction(body,binding,true,rpc,async()=>true,()=>now)).status!==409)throw Error("Replay accepted");
});

 // Official W5R1 compiled code fixture: ton-blockchain/wallet-contract-v5,
 // commit 4fab977f4fae3a37c1aac216ed2b7e611a9bc2af, build/wallet_v5.compiled.json.
const w5Code=Cell.fromBoc(Buffer.from("b5ee9c7241021401000281000114ff00f4a413f4bcf2c80b01020120020d020148030402dcd020d749c120915b8f6320d70b1f2082106578746ebd21821073696e74bdb0925f03e082106578746eba8eb48020d72101d074d721fa4030fa44f828fa443058bd915be0ed44d0810141d721f4058307f40e6fa1319130e18040d721707fdb3ce03120d749810280b99130e070e2100f020120050c020120060902016e07080019adce76a2684020eb90eb85ffc00019af1df6a2684010eb90eb858fc00201480a0b0017b325fb51341c75c875c2c7e00011b262fb513435c280200019be5f0f6a2684080a0eb90fa02c0102f20e011e20d70b1f82107369676ebaf2e08a7f0f01e68ef0eda2edfb218308d722028308d723208020d721d31fd31fd31fed44d0d200d31f20d31fd3ffd70a000af90140ccf9109a28945f0adb31e1f2c087df02b35007b0f2d0845125baf2e0855036baf2e086f823bbf2d0882292f800de01a47fc8ca00cb1f01cf16c9ed542092f80fde70db3cd81003f6eda2edfb02f404216e926c218e4c0221d73930709421c700b38e2d01d72820761e436c20d749c008f2e09320d74ac002f2e09320d71d06c712c2005230b0f2d089d74cd7393001a4e86c128407bbf2e093d74ac000f2e093ed55e2d20001c000915be0ebd72c08142091709601d72c081c12e25210b1e30f20d74a111213009601fa4001fa44f828fa443058baf2e091ed44d0810141d718f405049d7fc8ca0040048307f453f2e08b8e14038307f45bf2e08c22d70a00216e01b3b0f2d090e2c85003cf1612f400c9ed54007230d72c08248e2d21f2e092d200ed44d0d2005113baf2d08f54503091319c01810140d721d70a00f2e08ee2c8ca0058cf16c9ed5493f2c08de20010935bdb31e1d74cd0b4d6c35e","hex"))[0];
const w5Id=2147483645;
function w5Data(pub:Buffer,id=w5Id,seq=0,allowed=true,extension=false){
 return beginCell().storeBit(allowed).storeUint(seq,32).storeUint(id,32).storeBuffer(pub).storeBit(extension).endCell();
}
async function w5Fixture(opts:{id?:number,allowed?:boolean,seq?:number,extension?:boolean,code?:Cell,domain?:string}={}){
 const key=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 const pub=Buffer.from(await crypto.subtle.exportKey("raw",key.publicKey));
 const init={code:opts.code??w5Code,data:w5Data(pub,opts.id??w5Id,opts.seq??0,opts.allowed??true,opts.extension??false)};
 const address=contractAddress(0,init);
 const domain=opts.domain??"freegment.com",domainBytes=Buffer.from(domain,"utf8");
 const wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8);dl.writeUInt32LE(domainBytes.length);ts.writeBigUInt64LE(BigInt(now));
 const digest=await sha(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect"),await sha(Buffer.concat([Buffer.from("ton-proof-item-v2/"),wc,address.hash,dl,domainBytes,ts,Buffer.from(payload)]))]));
 return {network:"-3",address:address.toRawString(),public_key:pub.toString("hex"),state_init:beginCell().store(storeStateInit(init)).endCell().toBoc().toString("base64"),proof:{domain:{value:domain,lengthBytes:domainBytes.length},payload,timestamp:now,signature:Buffer.from(await crypto.subtle.sign("Ed25519",key.privateKey,digest)).toString("base64")}};
}
async function rejectsW5(f:Record<string,unknown>,allow=true){
 let rejected=false;try{await verifyIsolatedTonProof(f,now,allow)}catch{rejected=true}if(!rejected)throw Error("Unexpected proof acceptance");
}
Deno.test("R5 W5R1 requires explicit opt-in, official code, default testnet ID and canonical state",async()=>{
 if(w5Code.hash().toString("hex")!=="20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f")throw Error("Wrong fixture");
 const f=await w5Fixture();
 const p=await verifyIsolatedTonProof(f,now,true);
 if(p.walletVersion!=="v5r1"||p.walletId!==w5Id||p.wallet!==f.address)throw Error("W5 proof mismatch");
 await rejectsW5(f,false);
 for(const opt of [{id:2147483409},{id:w5Id-1},{allowed:false},{seq:1},{extension:true},{code:beginCell().storeUint(123,32).endCell()}])await rejectsW5(await w5Fixture(opt));
 for(const bad of [{...f,network:"-239"},{...f,address:"0:"+"b".repeat(64)},{...f,public_key:"a".repeat(64)},{...f,proof:{...f.proof,signature:"A".repeat(88)}},{...f,proof:{...f.proof,domain:{value:"other.example",lengthBytes:13}}}])await rejectsW5(bad);
 const lib=new Cell({exotic:true,bits:beginCell().storeUint(2,8).storeBuffer(w5Code.hash()).endCell().bits,refs:[]});
 if((await verifyIsolatedTonProof(await w5Fixture({code:lib}),now,true)).walletVersion!=="v5r1")throw Error("Canonical W5 library rejected");
 const wrongLib=new Cell({exotic:true,bits:beginCell().storeUint(2,8).storeBuffer(Buffer.alloc(32,1)).endCell().bits,refs:[]});
 await rejectsW5(await w5Fixture({code:wrongLib}));
});
Deno.test("R5 W5R1 requires two matching active testnet observations, key, ID and empty extensions",async()=>{
 const f=await w5Fixture(),pub=Buffer.from(f.public_key,"hex"),d=w5Data(pub,w5Id,3);
 const center={ok:true,result:{state:"active",sync_utime:Math.floor(Date.now()/1000),code:w5Code.toBoc().toString("base64"),data:d.toBoc().toString("base64")}};
 const api={address:f.address,status:"active",code:w5Code.toBoc().toString("hex"),data:d.toBoc().toString("hex")};
 const check=(a:unknown,b:unknown,version:"v4r2"|"v5r1"="v5r1")=>checkTestnetWalletAccount(f.address,f.public_key,w5Id,async(input,init)=>{
  if(init?.method!=="GET"||init.redirect!=="error")throw Error("Not read only");
  const u=new URL(String(input));if(u.hostname==="testnet.toncenter.com")return Response.json(a);if(u.hostname==="testnet.tonapi.io")return Response.json(b);throw Error("Unexpected endpoint");
 },version);
 if(!await check(center,api))throw Error("W5 active account rejected");
 if(await check(center,api,"v4r2"))throw Error("Cross-version acceptance");
 for(const bad of [{...api,status:"uninit"},{...api,address:"0:"+"1".repeat(64)},{...api,code:walletCode.toBoc().toString("hex")},...[
  w5Data(pub,w5Id,4),w5Data(pub,w5Id,3,false),w5Data(pub,2147483409,3),w5Data(Buffer.alloc(32,1),w5Id,3),w5Data(pub,w5Id,3,true,true)
 ].map(x=>({...api,data:x.toBoc().toString("hex")}))]){
  if(await check(center,bad))throw Error("Unsafe W5 account accepted");
 }
});
Deno.test("R5 W5 endpoint keeps default-off, binds version, and consumes a challenge once",async()=>{
 const f=await w5Fixture();let consumed=0,observed=0;
 const body={...f,action:"verify-offchain-test-wallet-proof"};
 const rpc=async(name:string,args:Record<string,unknown>)=>{
  if(name==="v4_offchain_claim_request")return {data:true,error:null};
  if(name!=="v4_offchain_consume_test_wallet_challenge"||args.p_wallet!==f.address||args.p_actor!==binding.p_actor||args.p_session!==binding.p_session||args.p_id!==binding.p_id)throw Error("Unexpected binding");
  consumed++;return {data:consumed===1,error:null};
 };
 const check:typeof checkTestnetWalletAccount=async(w,p,id,_read,v)=>{observed++;return w===f.address&&p===f.public_key&&id===w5Id&&v==="v5r1"};
 if((await testWalletProofAction(body,binding,false,rpc,check,()=>now,true)).status!==503)throw Error("Default off");
 if((await testWalletProofAction(body,binding,true,rpc,check,()=>now)).status!==409||observed!==0)throw Error("W5 opt-in bypass");
 if((await testWalletProofAction(body,binding,true,rpc,async()=>false,()=>now,true)).status!==409||consumed!==0)throw Error("Unobserved proof consumed");
 const ok=await testWalletProofAction(body,binding,true,rpc,check,()=>now,true);
 if(ok.status!==200||Number(consumed)!==1||ok.body.payment_enabled!==false||ok.body.may_broadcast!==false||ok.body.fixture_only!==true)throw Error("Unsafe proof");
 if((await testWalletProofAction(body,binding,true,rpc,check,()=>now,true)).status!==409)throw Error("Replay accepted");
});

Deno.test("R5 staging domain is exact, cryptographically bound, and not interchangeable with production",async()=>{
 const domain="sen-gains-figures-complications.trycloudflare.com",f=await w5Fixture({domain});
 if((await verifyIsolatedTonProof(f,now,true,domain)).wallet!==f.address)throw Error("Staging proof rejected");
 const main=await w5Fixture();
 for(const [input,expected,time] of [[f,"freegment.com",now],[main,domain,now],[f,"attacker.example",now],[{...f,proof:{...f.proof,domain:{value:domain,lengthBytes:13}}},domain,now],[{...f,proof:{...f.proof,domain:{value:domain+".evil",lengthBytes:domain.length+5}}},domain,now],[f,domain,now+121]] as const){
  let denied=false;try{await verifyIsolatedTonProof(input,time,true,expected)}catch{denied=true}if(!denied)throw Error("Unsafe domain or time accepted");
 }
 const rpc=async(name:string,args:Record<string,unknown>)=>({data:name==="v4_offchain_claim_request"||args.p_session===binding.p_session,error:null});
 if((await testWalletProofAction({...main,action:"verify-offchain-test-wallet-proof"},binding,true,rpc,async()=>true,()=>now,true,domain)).status!==409)throw Error("Production proof accepted by staging");
});

Deno.test("R5 synthetic W5 endpoint propagates distinct session binding and fails closed on rejected consumption",async()=>{
 const f=await w5Fixture(), other={...binding,p_actor:"synthetic-actor-b",p_session:"synthetic-session-b",p_verified_at:"synthetic-verified-b"};
 const body={...f,action:"verify-offchain-test-wallet-proof"};
 let consumed=false,attempts=0;
 // This is a mocked persistence contract, not a live SQL or physical-device replay test.
 const rpc=async(name:string,args:Record<string,unknown>)=>{
  if(name==="v4_offchain_claim_request")return {data:true,error:null};
  if(name!=="v4_offchain_consume_test_wallet_challenge")throw Error("Unexpected RPC");
  attempts++;
  const match=args.p_actor===binding.p_actor&&args.p_session===binding.p_session&&args.p_id===binding.p_id&&args.p_verified_at===binding.p_verified_at&&args.p_payload===f.proof.payload&&args.p_wallet===f.address&&args.p_timestamp===now;
  if(!match||consumed)return {data:false,error:null};
  consumed=true;return {data:true,error:null};
 };
 const run=(b:typeof binding)=>testWalletProofAction(body,b,true,rpc,async()=>true,()=>now,true);
 const denied=await run(other);
 if(denied.status!==409||denied.body.success!==false||consumed)throw Error("Rejected cross-session RPC must fail closed");
 const valid=await run(binding);
 if(valid.status!==200||valid.body.success!==true||!consumed||valid.body.payment_enabled!==false||valid.body.may_broadcast!==false)throw Error("Valid synthetic owner proof failed");
 const replay=await run(binding);
 if(replay.status!==409||replay.body.success!==false||attempts!==3)throw Error("Rejected repeated RPC must fail closed");
});

import {handleCandidateRequest} from "../../../tests/r5-revocation-candidate/integration-http.ts";
import type {RouterPorts} from "../../../tests/r5-revocation-candidate/router.ts";
Deno.test("R5 HTTP boundary rejects synthetic repeated or mismatched session proof via mocked persistence",async()=>{
 const domain="sen-gains-figures-complications.trycloudflare.com",origin="https://"+domain,f=await w5Fixture({domain});
 const a="00000000-0000-4000-8000-000000000001",s="00000000-0000-4000-8000-000000000002",other="00000000-0000-4000-8000-000000000003";
 const verified=new Date((now-10)*1000).toISOString(),issuer="https://fixture.invalid/auth/v1";
 let consumed=false,calls=0;
 const p:RouterPorts={environment:"staging",approvedOrigin:origin,revokeEnabled:false,closeEnabled:false,proofEnabled:true,allowW5:true,
 auth:{issuer,now:()=>now,allowedIds:new Set(["123"]),verifyJwt:async token=>({sub:a,session_id:token==="fixture.owner.fixture"?s:other,iss:issuer,aud:"authenticated",role:"authenticated",exp:now+60}),lookupLiveIdentity:async(actor,session)=>({actor,session_id:session,telegram_id:"123",verified_at:verified,expires_at:new Date((now+60)*1000).toISOString(),live:true})},
 checkAccount:async()=>true,rate:async()=>true,rpc:async(name,args)=>{
  if(name!=="v4_offchain_consume_test_wallet_challenge")throw Error("unexpected RPC");
  calls++;
  if(args.p_actor!==a||args.p_session!==s||args.p_verified_at!==verified||args.p_payload!==f.proof.payload||consumed)return {data:false,error:null};
  consumed=true;return {data:true,error:null};
 }};
 const run=(token:string)=>handleCandidateRequest(new Request(origin+"/fixture",{method:"POST",headers:{origin,"content-type":"application/json",authorization:"Bearer "+token},body:JSON.stringify({...f,action:"verify-offchain-test-wallet-proof"})}),p);
 if((await run("fixture.other.fixture")).status!==409||consumed)throw Error("mismatched session accepted");
 const accepted=await run("fixture.owner.fixture");const result=await accepted.json();
 if(accepted.status!==200||!consumed||result.payment_enabled!==false||result.may_broadcast!==false||result.ownership_transfer_enabled!==false)throw Error("unsafe fixture result");
 if((await run("fixture.owner.fixture")).status!==409||calls!==3)throw Error("replay accepted");
});
