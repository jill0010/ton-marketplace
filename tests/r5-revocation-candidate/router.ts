// Review-only action router; no Deno.serve, deployment entrypoint or live adapters.
import {testWalletProofAction,r5StagingProofDomain} from "../../supabase/functions/v4-telegram-login/test-wallet-proof.ts";
import {revokeProof,revokeAction,type Context} from "./server.ts";
import {resolveVerifiedBinding,type AuthPorts} from "./auth.ts";
export type RouterPorts=Omit<Context,"resolveBinding"|"origin">&{
 auth:AuthPorts;proofEnabled:boolean;allowW5:boolean;closeEnabled:boolean;
 checkAccount:NonNullable<Parameters<typeof testWalletProofAction>[4]>;
};
const flags={payment_enabled:false,may_broadcast:false,ownership_transfer_enabled:false,fixture_only:true};
const response=(status:number,code:string)=>({status,body:{success:status===200,code,...flags}});
export async function routeCandidate(method:string,origin:string,authorization:string|null,body:unknown,p:RouterPorts){
 if(p.environment!=="staging")return response(503,"R5_NOT_RELEASED");
 if(method!=="POST")return response(405,"R5_METHOD_DENIED");
 if(p.approvedOrigin!=="https://"+r5StagingProofDomain||origin!==p.approvedOrigin)return response(403,"R5_ORIGIN_DENIED");
 if(!body||typeof body!=="object"||Array.isArray(body))return response(400,"R5_INVALID_REQUEST");
 const b=body as Record<string,unknown>;
 if(!["issue-offchain-test-wallet-proof","verify-offchain-test-wallet-proof",revokeAction,"close-r5-wallet-session","read-r5-wallet-session-state"].includes(String(b.action)))return response(400,"R5_INVALID_REQUEST");
 const resolveBinding=()=>resolveVerifiedBinding(authorization,p.auth);
 if(b.action===revokeAction)return revokeProof(b,{...p,origin,resolveBinding});
 try{
  const binding=await resolveBinding();
  if(!binding)return response(403,"R5_IDENTITY_REQUIRED");
  if(b.action==="read-r5-wallet-session-state"){
   if(!p.closeEnabled)return response(503,"R5_CLOSE_NOT_RELEASED");
   if(Object.keys(b).length!==1)return response(400,"R5_INVALID_REQUEST");
   if(!await p.rate(binding))return response(429,"R5_RETRY_LATER");
   const r=await p.rpc("r5_wallet_session_state",binding);
   if(r.error||!["ready","pending","closed"].includes(String(r.data)))return response(409,"R5_STATE_UNCONFIRMED");
   return {status:200,body:{success:true,state:r.data,...flags}};
  }
  if(b.action==="close-r5-wallet-session"){
   if(!p.closeEnabled)return response(503,"R5_CLOSE_NOT_RELEASED");
   if(Object.keys(b).length!==1)return response(400,"R5_INVALID_REQUEST");
   if(!await p.rate(binding))return response(429,"R5_RETRY_LATER");
   const r=await p.rpc("r5_close_wallet_session",binding);
   return r.error||r.data!==true?response(409,"R5_CLOSE_UNCONFIRMED"):response(200,"R5_WALLET_SESSION_CLOSED");
  }
  const result=await testWalletProofAction(b,binding,p.proofEnabled,async(name,args)=>{
   if(name==="v4_offchain_claim_request")return {data:await p.rate(binding),error:null};
   if(name==="v4_offchain_issue_test_wallet_challenge")return p.rpc("r5_issue_test_wallet_attempt",args);
   if(name==="v4_offchain_consume_test_wallet_challenge")return p.rpc(name,args);
   return {data:false,error:true};
  },p.checkAccount,p.auth.now,p.allowW5,r5StagingProofDomain);
  return {...result,body:{...result.body,...flags}};
 }catch{return response(503,"R5_UNAVAILABLE")}
}
