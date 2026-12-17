import {useCallback,useLayoutEffect,useRef} from "react";
import {useAdminSession} from "./AdminSessionProvider";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {supabase} from "../lib/supabase";
import {adminNativeScope} from "../lib/admin-native-scope";
import {checkedAdminBearer,runBoundAdmin,runAdminWalletStep,walletStepStatus} from "../lib/admin-operation-scope";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";
import {exclusiveAdminAuth} from "../lib/admin-auth-coordination.mjs";
async function read(){const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session}
async function rpc(name:"v4_ops_wallet_step_status"|"v4_ops_wallet_step_challenge",token:string):Promise<unknown>{
 const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:"{}",signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("钱包复核接口未确认。");
 return r.json();
}
// Used only inside the persistent admin shell. Never grants native AAL2,
// never retries a write, never requests a transaction.
export function useAdminWalletConfirmation(){
 const {admission,captureAdmission}=useAdminSession(),[ton]=useTonConnectUI();
 const lifetime=useRef(0),mounted=useRef(false),flight=useRef(false);
 useLayoutEffect(()=>{++lifetime.current;mounted.current=true;return()=>{mounted.current=false;++lifetime.current}},[]);
 const walletOnly=admission?.walletOnly===true;
 const context=useCallback(async()=>{
  if(!admission||!mounted.current)throw Error("管理会话尚未建立。");
  const generation=lifetime.current,admitted=captureAdmission(admission),account=ton.wallet?.account;
  if(!account||account.chain!=="-239"||account.address!==admission.address||!account.walletStateInit)throw Error("请连接原已授权管理钱包。");
  const address=account.address,stateInit=account.walletStateInit;
  const live=()=>mounted.current&&generation===lifetime.current&&admitted()&&ton.wallet?.account.chain==="-239"&&ton.wallet.account.address===address&&ton.wallet.account.walletStateInit===stateInit;
  const expected=adminNativeScope(await read(),Date.now());
  if(!live()||!expected||expected.key!==admission.sessionKey||expected.actor!==admission.actor||expected.aal!==admission.sessionAal)throw Error("管理会话已变化。");
  return {expected,live,address,stateInit};
 },[admission,captureAdmission,ton]);
 const readStepStatus=useCallback(async()=>{
  const c=await context();
  return walletStepStatus(await runBoundAdmin(c.expected,read,c.live,Date.now,token=>rpc("v4_ops_wallet_step_status",token)));
 },[context]);
 const confirmStep=useCallback(async(mode:"wallet"|"observe",allowExisting=false)=>{
  if(flight.current)throw Error("已有钱包复核操作。");
  flight.current=true;
  try{
   const c=await context();
   return await exclusiveAdminAuth(c.live,async()=>{
    await checkedAdminBearer(c.expected,read,c.live,Date.now);
    return runAdminWalletStep({expected:c.expected,read,live:c.live,now:Date.now,mode,address:c.address,allowExisting,
     status:token=>rpc("v4_ops_wallet_step_status",token),
     challenge:token=>rpc("v4_ops_wallet_step_challenge",token),
     sign:text=>ton.signData({type:"text",text,network:"-239",from:c.address}),
     submit:async(token,nonce,result)=>{
      const r=await supabase.functions.invoke("v4-ops-wallet-step",{headers:{Authorization:"Bearer "+token},body:{nonce,result,state_init:c.stateInit}});
      if(r.error)throw Error("钱包签名未获服务器确认。");return r.data;
     }});
   });
  }finally{flight.current=false}
 },[context,ton]);
 const confirmWallet=useCallback(async()=>{
  if(!walletOnly)throw Error("当前会话尚未建立钱包签名授权。");
  await confirmStep("wallet",true);
 },[walletOnly,confirmStep]);
 return {walletOnly,confirmWallet,readStepStatus,confirmStep};
}
