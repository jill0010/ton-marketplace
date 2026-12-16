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
