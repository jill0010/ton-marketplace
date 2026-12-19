// Isolated nonpayable TON Proof. W5R1 candidate remains explicit opt-in.
import {Buffer} from "node:buffer";
import {Address,Cell,contractAddress,loadStateInit} from "@ton/core";
import {checkTestnetWalletAccount} from "./test-wallet-account.ts";
import {r5WalletData} from "./test-wallet-layout.ts";
type Binding={p_actor:string;p_session:string;p_id:string;p_verified_at:string};
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
// Exact pinned R5 domain; never derive from an untrusted client field.
export const r5StagingProofDomain="sen-gains-figures-complications.trycloudflare.com";
const payloadPattern=/^offchain-test-v1:[0-9a-f]{64}$/;
const flags={payment_enabled:false,may_broadcast:false,fixture_only:true};
const deny=(status:number,code:string)=>({status,body:{success:false,code,...flags}});
const sha=async(x:Uint8Array)=>new Uint8Array(await crypto.subtle.digest("SHA-256",Uint8Array.from(x)));
export async function verifyIsolatedTonProof(input:Record<string,unknown>,now:number,allowW5=false,expectedDomain="freegment.com"){
 if(expectedDomain!=="freegment.com"&&expectedDomain!==r5StagingProofDomain)throw Error("Unsupported proof domain");
 const domainBytes=Buffer.from(expectedDomain,"utf8");
 if(input.network!=="-3"||typeof input.address!=="string"||!/^0:[0-9a-f]{64}$/.test(input.address)||typeof input.state_init!=="string"||input.state_init.length>6144||typeof input.proof!=="object"||!input.proof)throw Error("Invalid proof");
 const p=input.proof as Record<string,unknown>,domain=p.domain as Record<string,unknown>|null;
 if(!domain||domain.value!==expectedDomain||domain.lengthBytes!==domainBytes.length||typeof p.payload!=="string"||!payloadPattern.test(p.payload)||typeof p.timestamp!=="number"||!Number.isSafeInteger(p.timestamp)||p.timestamp>now+5||p.timestamp<now-120||typeof p.signature!=="string"||p.signature.length!==88)throw Error("Invalid proof");
 const address=Address.parseRaw(input.address),root=Cell.fromBase64(input.state_init),slice=root.beginParse(),init=loadStateInit(slice);slice.endParse();
 if(root.isExotic||!init.code||!init.data||!contractAddress(0,init).equals(address))throw Error("Unsupported wallet");
 const {version:walletVersion,walletId,pub}=r5WalletData(init.code,init.data,allowW5,true);
 if(walletVersion==="v5r1"&&(init.splitDepth!==undefined&&init.splitDepth!==null||init.special!=null||init.libraries?.size))throw Error("Unsupported W5 StateInit");
 if(input.public_key!==undefined&&input.public_key!==pub.toString("hex"))throw Error("Public key mismatch");
 const signature=Buffer.from(p.signature,"base64");if(signature.length!==64||signature.toString("base64")!==p.signature)throw Error("Invalid signature");
 const wc=Buffer.alloc(4),dl=Buffer.alloc(4),ts=Buffer.alloc(8);wc.writeInt32BE(0);dl.writeUInt32LE(domainBytes.length);ts.writeBigUInt64LE(BigInt(p.timestamp));
 const message=Buffer.concat([Buffer.from("ton-proof-item-v2/"),wc,address.hash,dl,domainBytes,ts,Buffer.from(p.payload)]);
 const digest=await sha(Buffer.concat([Buffer.from([255,255]),Buffer.from("ton-connect"),await sha(message)]));
 const key=await crypto.subtle.importKey("raw",Uint8Array.from(pub),"Ed25519",false,["verify"]);
 if(!await crypto.subtle.verify("Ed25519",key,Uint8Array.from(signature),digest))throw Error("Invalid signature");
 return {wallet:address.toRawString(),payload:p.payload,timestamp:p.timestamp,publicKey:pub.toString("hex"),walletId,walletVersion};
}
export async function testWalletProofAction(body:Record<string,unknown>,binding:Binding,enabled:boolean,rpc:Rpc,checkAccount=checkTestnetWalletAccount,clock=()=>Math.floor(Date.now()/1000),allowW5=false,expectedDomain="freegment.com"){
 if(!enabled)return deny(503,"OFFCHAIN_TEST_PROOF_NOT_RELEASED");
 try{
  const rate=await rpc("v4_offchain_claim_request",{p_id:binding.p_id});if(rate.error||rate.data!==true)return deny(429,"OFFCHAIN_RETRY_LATER");
  if(body.action==="issue-offchain-test-wallet-proof"){
   if(Object.keys(body).length!==1)return deny(400,"OFFCHAIN_INVALID_PROOF");
   const payload="offchain-test-v1:"+Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
   const r=await rpc("v4_offchain_issue_test_wallet_challenge",{...binding,p_payload:payload});
   if(r.error||r.data!==true)return deny(409,"OFFCHAIN_PROOF_UNAVAILABLE");
   return {status:200,body:{success:true,available:true,payload,...flags}};
  }
  if(body.action!=="verify-offchain-test-wallet-proof"||Object.keys(body).some(k=>!["action","network","address","state_init","public_key","proof"].includes(k)))return deny(400,"OFFCHAIN_INVALID_PROOF");
  const p=await verifyIsolatedTonProof(body,clock(),allowW5,expectedDomain);
  if(!await checkAccount(p.wallet,p.publicKey,p.walletId,undefined,p.walletVersion))return deny(409,"OFFCHAIN_TEST_ACCOUNT_UNAVAILABLE");
  if(clock()-p.timestamp>120)return deny(409,"OFFCHAIN_PROOF_UNAVAILABLE");
  const r=await rpc("v4_offchain_consume_test_wallet_challenge",{...binding,p_payload:p.payload,p_wallet:p.wallet,p_timestamp:p.timestamp});
  if(r.error||r.data!==true)return deny(409,"OFFCHAIN_PROOF_UNAVAILABLE");
  return {status:200,body:{success:true,available:true,verified:true,address:p.wallet,network:"-3",...flags}};
 }catch{return deny(409,"OFFCHAIN_PROOF_UNAVAILABLE")}
}
