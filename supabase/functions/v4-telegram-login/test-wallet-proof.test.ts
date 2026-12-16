import {Buffer} from "node:buffer";
import {WalletContractV4,beginCell,storeStateInit} from "npm:@ton/ton";
import {verifyIsolatedTonProof,testWalletProofAction} from "./test-wallet-proof.ts";
const now=1700000000,payload="offchain-test-v1:"+"a".repeat(64),binding={p_actor:"actor",p_session:"session",p_id:"123",p_verified_at:"verified"};
const sha=async(x:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",Uint8Array.from(x)));
async function fixture(){
 const key=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
 const publicKey=Buffer.from(await crypto.subtle.exportKey("raw",key.publicKey)),w=WalletContractV4.create({workchain:0,publicKey});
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
