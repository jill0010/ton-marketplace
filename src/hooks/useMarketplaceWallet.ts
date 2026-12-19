import {useEffect,useRef,useState} from "react";
import {useTonAddress,useTonConnectUI} from "@tonconnect/ui-react";
import {anonymousSupabase,ensureAnonymousSession} from "../lib/supabase";
import {useLanguage} from "../lib/useLanguage";
import {walletFeedback} from "../lib/wallet-feedback";
import {createMarketplaceWalletLogin,type VerifiedWallet} from "../lib/marketplace-wallet-login";
import {createWalletAuthScope} from "../lib/wallet-auth-scope";

// Explicit, attempt-bound credentials avoid a second GoTrue session lock after scanning.
// Only the existing proof endpoints may receive this anonymous access token.
type ProofEndpoint="ton-proof-challenge"|"ton-proof-verify"|"ton-proof-status";
async function proofRequest(endpoint:ProofEndpoint,token:string,body:object){
 const response=await fetch(new URL("/functions/v1/"+endpoint,import.meta.env.VITE_SUPABASE_URL),{
  method:"POST",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,Authorization:"Bearer "+token,"Content-Type":"application/json"},
  body:JSON.stringify(body),credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000),
 });
 if(!response.ok)throw Error("Wallet proof HTTP "+response.status);
 return await response.json();
}
export function useMarketplaceWallet(){
 const [ton]=useTonConnectUI(),address=useTonAddress(),{language}=useLanguage();
 const [state,setState]=useState<{connecting:boolean;verifying:boolean;walletVerification:VerifiedWallet|null;feedback:"none"|"failed"|"unsupported"|"network"|"verified"}>({connecting:false,verifying:true,walletVerification:null,feedback:"none"});
 const login=useRef<ReturnType<typeof createMarketplaceWalletLogin>|null>(null);
 useEffect(()=>{
  let started=0,qrReady=0,callbackAt=0,modalClosed=0;
  type Binding=ReturnType<ReturnType<typeof createWalletAuthScope>["capture"]>;
  let activeProof:{payload:string;token:string;binding:Binding}|null=null;
  const prepared=new Map<string,{token:string;binding:Binding}>();
  let disposed=false;
  const auth=createWalletAuthScope(Date.now,()=>{activeProof=null;prepared.clear();controller.invalidate()});
  const requireCurrent=(binding:Binding)=>{if(disposed||!auth.current(binding))throw Error("Wallet Auth session changed")};
  const timing=(stage:string,since:number)=>console.info("[Freegment wallet timing]",{stage,ms:Math.round(performance.now()-since)});
  const controller=createMarketplaceWalletLogin({
   wallet:()=>ton.wallet,
   challenge:async()=>{
    started=performance.now();qrReady=0;callbackAt=0;modalClosed=0;
    const epoch=auth.epoch();let session=await ensureAnonymousSession();
    let binding=auth.capture(session,epoch);requireCurrent(binding);
    // Refresh only before the QR, with enough lifetime for the 300-second challenge.
    if(!session.expires_at||session.expires_at*1000-Date.now()<330000){
     const {data,error}=await anonymousSupabase.auth.refreshSession();
     if(error||!data.session||data.session.user.id!==session.user.id||!data.session.user.is_anonymous)throw Error("Wallet session unavailable");
     session=data.session;binding=auth.capture(session,epoch);requireCurrent(binding);
    }
    if(!session.expires_at||session.expires_at*1000-Date.now()<330000)throw Error("Wallet session lifetime insufficient");
    timing("anonymous_session_ready",started);
    const before=performance.now();
    const data=await proofRequest("ton-proof-challenge",session.access_token,{});
    requireCurrent(binding);
    if(data?.success!==true||typeof data.payload!=="string"||!/^[a-f0-9]{64}$/.test(data.payload))throw Error("Wallet challenge unavailable");
    if(prepared.size>=4)prepared.clear();
    prepared.set(data.payload,{token:session.access_token,binding});
    timing("challenge_request",before);
    return data.payload;
   },
   parameters:payload=>{
    if(payload){
     const attempt=prepared.get(payload);prepared.clear();
     if(!attempt)throw Error("Wallet attempt unavailable");requireCurrent(attempt.binding);
     activeProof={payload,...attempt};qrReady=performance.now();
     ton.setConnectionNetwork("-239");ton.setConnectRequestParameters({state:"ready",value:{tonProof:payload}});
    }else{activeProof=null;prepared.clear();ton.setConnectRequestParameters(null);}
   },
   open:()=>{timing("qr_open_requested",started);return ton.openModal()},
   disconnect:()=>ton.disconnect(),
   verify:async(wallet,proof)=>{
    const account=wallet.account;
    const attempt=activeProof;
    if(!attempt||proof.payload!==attempt.payload)throw Error("Wallet proof attempt mismatch");requireCurrent(attempt.binding);
    const before=performance.now();
    if(callbackAt)timing("callback_to_verify_dispatch",callbackAt);
    try{const result=await proofRequest("ton-proof-verify",attempt.token,{address:account.address,network:account.chain,public_key:account.publicKey,proof:{...proof,state_init:account.walletStateInit}});requireCurrent(attempt.binding);return result}
    finally{timing("verify_http_roundtrip",before)}
   },
   restore:async()=>{
    const before=performance.now();
    const epoch=auth.epoch(),session=await ensureAnonymousSession(),binding=auth.capture(session,epoch);requireCurrent(binding);
    try{const result=await proofRequest("ton-proof-status",session.access_token,{});requireCurrent(binding);return result}
    finally{timing("restore_roundtrip",before)}
   },
   publish:next=>{if(next.feedback==="verified"&&callbackAt){timing("callback_to_verified",callbackAt);callbackAt=0}setState(next)},
  });
  login.current=controller;
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange((event,session)=>{if(!disposed)auth.event(event,session)});
  const clock=window.setInterval(auth.tick,1000);
  window.addEventListener("focus",auth.tick);
  document.addEventListener("visibilitychange",auth.tick);
  const unsubscribe=ton.onStatusChange(wallet=>{
   if(wallet&&activeProof&&!callbackAt){callbackAt=performance.now();if(qrReady)timing("qr_ready_to_sdk_callback",qrReady);if(modalClosed)timing("modal_close_to_sdk_callback",modalClosed)}
   void controller.onWallet(wallet);
  });
  const unsubscribeModal=ton.onModalStateChange(state=>{if(state.status==="closed"&&activeProof){modalClosed=performance.now();if(qrReady)timing("qr_ready_to_modal_close",qrReady)}});
  // SDK guarantees its initial restoration has completed before this resolves.
  void ton.connectionRestored.then(()=>controller.start(),()=>controller.start());
  return()=>{disposed=true;subscription.unsubscribe();window.clearInterval(clock);window.removeEventListener("focus",auth.tick);document.removeEventListener("visibilitychange",auth.tick);controller.dispose();activeProof=null;prepared.clear();unsubscribe();unsubscribeModal();if(login.current===controller)login.current=null};
 },[ton]);
 const isWalletVerified=state.walletVerification?.verified===true&&state.walletVerification.address===ton.wallet?.account.address&&ton.wallet?.account.chain==="-239";
 return {walletAddress:isWalletVerified?address:"",connecting:state.connecting,verifying:state.verifying,walletVerification:isWalletVerified?state.walletVerification:null,isWalletVerified,proofMessage:walletFeedback(state.feedback,language,state.walletVerification?.walletVersion),connectAndVerifyWallet:async(force=false)=>{await login.current?.connect(force)},disconnectWallet:async()=>{await login.current?.disconnect()}};
}
