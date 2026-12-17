// Review-only composition; no listener, deployed configuration, live provider or credentials.
import {handleCandidateRequest,liveIdentityLookup} from "./integration-http.ts";
import {routeCandidate,type RouterPorts} from "./router.ts";
import {resolveJwtScope,resolveVerifiedBinding} from "./auth.ts";
import {finishCandidateOAuth} from "./oauth-callback.ts";
import {base64url,pkceChallenge} from "../../supabase/functions/v4-telegram-login/pkce.ts";
import {r5StagingProofDomain} from "../../supabase/functions/v4-telegram-login/test-wallet-proof.ts";
type Scope={p_actor:string;p_session:string};
type Ports=RouterPorts&{
 identityEnabled:boolean;
 oauthEnabled:boolean;
 scopeLive:(scope:Scope)=>Promise<boolean>;
 oauthRate:(scope:Scope)=>Promise<boolean>;
 exchangeAndVerify:Parameters<typeof finishCandidateOAuth>[1]["exchangeAndVerify"];
};
const flags={payment_enabled:false,may_broadcast:false,ownership_transfer_enabled:false,fixture_only:true};
const reply=(status:number,code:string,extra:Record<string,unknown>={})=>({status,body:{success:status===200,code,...extra,...flags}});
const allowed=new Set(["r5_lookup_live_identity","r5_oauth_start","v4_telegram_login_claim","r5_oauth_finish_profile","r5_oauth_logout","r5_issue_test_wallet_attempt","v4_offchain_consume_test_wallet_challenge","r5_revoke_test_wallet_attempt","r5_close_wallet_session","r5_wallet_session_state"]);
export function createStagingEntry(p:Ports){
 const rpc:RouterPorts["rpc"]=async(name,args)=>allowed.has(name)?p.rpc(name,args):{data:false,error:true};
 const lookup=liveIdentityLookup(rpc);
 const auth={...p.auth,lookupLiveIdentity:async(actor:string,session:string)=>await p.scopeLive({p_actor:actor,p_session:session})?lookup(actor,session):null};
 const config={...p,auth,rpc};
 return (req:Request)=>handleCandidateRequest(req,config,5000,async(method,origin,authorization,body)=>{
  if(p.environment!=="staging"||p.approvedOrigin!=="https://"+r5StagingProofDomain||origin!==p.approvedOrigin||!p.identityEnabled)return reply(503,"R5_NOT_RELEASED");
  if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,"R5_INVALID_REQUEST");
  const b=body as Record<string,unknown>;
  if(!["start","finish","logout","status"].includes(String(b.action)))return routeCandidate(method,origin,authorization,b,config);
  try{
   const scope=async()=>{const s=await resolveJwtScope(authorization,auth);return s&&await p.scopeLive(s)?s:null};
   const s=await scope();if(!s)return reply(403,"R5_IDENTITY_REQUIRED");
   if(!await p.oauthRate(s))return reply(429,"R5_RETRY_LATER");
   if(b.action==="status"){
    if(Object.keys(b).length!==1)return reply(400,"R5_INVALID_REQUEST");
    const binding=await resolveVerifiedBinding(authorization,auth);
    return reply(200,"R5_STATUS",{verified:!!binding});
   }
   if(!p.oauthEnabled)return reply(503,"R5_OAUTH_NOT_RELEASED");
   if(b.action==="start"){
    if(Object.keys(b).length!==1)return reply(400,"R5_INVALID_REQUEST");
    const rand=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));
    const state=rand(),verifier=rand(),nonce=rand();
    const r=await rpc("r5_oauth_start",{...s,p_state:state,p_verifier:verifier,p_nonce:nonce});
    if(r.error||r.data!==true)return reply(409,"R5_START_UNCONFIRMED");
    return reply(200,"R5_START",{state,nonce,code_challenge:await pkceChallenge(verifier)});
   }
   if(b.action==="finish"){
    if(Object.keys(b).length!==3)return reply(400,"R5_INVALID_REQUEST");
    const ok=await finishCandidateOAuth({state:b.state,code:b.code},{scope,rpc,exchangeAndVerify:p.exchangeAndVerify,allowedIds:auth.allowedIds});
    return ok?reply(200,"R5_IDENTITY_VERIFIED"):reply(409,"R5_FINISH_UNCONFIRMED");
   }
   if(Object.keys(b).length!==1)return reply(400,"R5_INVALID_REQUEST");
   const binding=await resolveVerifiedBinding(authorization,auth);if(!binding)return reply(403,"R5_IDENTITY_REQUIRED");
   const r=await rpc("r5_oauth_logout",binding);
   return r.error||r.data!==true?reply(409,"R5_LOGOUT_UNCONFIRMED"):reply(200,"R5_LOGGED_OUT");
  }catch{return reply(503,"R5_UNAVAILABLE")}
 });
}
