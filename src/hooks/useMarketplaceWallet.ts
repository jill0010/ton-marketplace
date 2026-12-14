import {useEffect,useRef,useState} from "react";
import {useTonAddress,useTonConnectUI} from "@tonconnect/ui-react";
import {anonymousSupabase,ensureAnonymousSession} from "../lib/supabase";
import {useLanguage} from "../lib/useLanguage";
import {walletFeedback} from "../lib/wallet-feedback";
import {createMarketplaceWalletLogin,type VerifiedWallet} from "../lib/marketplace-wallet-login";

export function useMarketplaceWallet(){
 const [ton]=useTonConnectUI(),address=useTonAddress(),{language}=useLanguage();
 const [state,setState]=useState<{connecting:boolean;verifying:boolean;walletVerification:VerifiedWallet|null;feedback:"none"|"failed"|"unsupported"|"network"|"verified"}>({connecting:false,verifying:true,walletVerification:null,feedback:"none"});
 const login=useRef<ReturnType<typeof createMarketplaceWalletLogin>|null>(null);
 useEffect(()=>{
  const controller=createMarketplaceWalletLogin({
   wallet:()=>ton.wallet,
   challenge:async()=>{
    await ensureAnonymousSession();
    const {data,error}=await anonymousSupabase.functions.invoke("ton-proof-challenge",{body:{}});
    if(error||data?.success!==true||typeof data.payload!=="string")throw Error("Wallet challenge unavailable");
    return data.payload;
   },
   parameters:payload=>{
    if(payload){ton.setConnectionNetwork("-239");ton.setConnectRequestParameters({state:"ready",value:{tonProof:payload}})}
    else ton.setConnectRequestParameters(null);
   },
   open:()=>ton.openModal(),
   disconnect:()=>ton.disconnect(),
   verify:async(wallet,proof)=>{
    const account=wallet.account;
    const {data,error}=await anonymousSupabase.functions.invoke("ton-proof-verify",{body:{address:account.address,network:account.chain,public_key:account.publicKey,proof:{...proof,state_init:account.walletStateInit}}});
    if(error)throw error;return data;
   },
   restore:async()=>{
    await ensureAnonymousSession();
    const {data,error}=await anonymousSupabase.functions.invoke("ton-proof-status",{body:{}});
    if(error)throw error;return data;
   },
   publish:setState,
  });
  login.current=controller;
  const unsubscribe=ton.onStatusChange(wallet=>void controller.onWallet(wallet));
  // SDK guarantees its initial restoration has completed before this resolves.
  void ton.connectionRestored.then(()=>controller.start(),()=>controller.start());
  return()=>{controller.dispose();unsubscribe();if(login.current===controller)login.current=null};
 },[ton]);
 const isWalletVerified=state.walletVerification?.verified===true&&state.walletVerification.address===ton.wallet?.account.address&&ton.wallet?.account.chain==="-239";
 return {walletAddress:isWalletVerified?address:"",connecting:state.connecting,verifying:state.verifying,walletVerification:isWalletVerified?state.walletVerification:null,isWalletVerified,proofMessage:walletFeedback(state.feedback,language,state.walletVerification?.walletVersion),connectAndVerifyWallet:async(force=false)=>{await login.current?.connect(force)},disconnectWallet:async()=>{await login.current?.disconnect()}};
}
