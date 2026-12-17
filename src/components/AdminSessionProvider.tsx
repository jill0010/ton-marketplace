import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {useTonConnectUI,useTonWallet} from "@tonconnect/ui-react";
import {supabase} from "../lib/supabase";
import {matchesAdminWalletProof,type AdminWalletAdmission} from "../lib/admin-wallet-admission";
import {adminSessionRejected,retryAdminRead,withAdminReadDeadline,parallelAdminIdentityReads} from "../lib/admin-session-recovery";
import {initialAdminSession,visibleAdminAdmission,type AdminSessionView} from "../lib/admin-session-view";
// Read-only RPCs reuse the same native bearer already checked by getUser.
// Never send a service key or retry an authorization rejection.
async function readAdminProof(name:"v4_ops_fast_session_status"|"v4_ops_wallet_status",token:string){
 const res=await fetch(import.meta.env.VITE_SUPABASE_URL+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:"{}",signal:AbortSignal.timeout(10000)}).catch(()=>{throw Object.assign(new Error("Admin proof read unavailable"),{name:"FunctionsFetchError"})});
 const body=await res.json().catch(()=>null);
 return res.ok?{data:body,error:null}:{data:null,error:{status:res.status,code:body?.code,message:body?.message}};
}
type Shared={view:AdminSessionView;admission:AdminWalletAdmission|null;restore:()=>Promise<void>;accept:(a:AdminWalletAdmission)=>void;forgetWallet:()=>void;beginLogin:()=>void;finishLogin:()=>void;logout:()=>Promise<void>};
const Context=createContext<Shared|null>(null);
export function useAdminSession(){const ctx=useContext(Context);if(!ctx)throw Error("AdminSessionProvider is required");return ctx}
export function AdminSessionProvider({children}:{children:ReactNode}){
 const [ton]=useTonConnectUI(),wallet=useTonWallet();
 const [view,setView]=useState(initialAdminSession),ref=useRef(initialAdminSession),seq=useRef(0),mounted=useRef(false),restored=useRef(false),running=useRef(false),loginPending=useRef(false),[now,setNow]=useState(()=>Date.now());
 const publish=useCallback((v:AdminSessionView)=>{ref.current=v;if(mounted.current)setView(v)},[]);
 const clear=useCallback(()=>{++seq.current;running.current=false;publish({...initialAdminSession,formal:"denied",phase:"ready"})},[publish]);
 const forgetWallet=useCallback(()=>{++seq.current;running.current=false;publish({...ref.current,admission:null,expiresAt:0,phase:"ready"})},[publish]);
 const beginLogin=useCallback(()=>{loginPending.current=true;forgetWallet()},[forgetWallet]);
 const finishLogin=useCallback(()=>{loginPending.current=false},[]);
 const accept=useCallback((a:AdminWalletAdmission)=>{
  if(ton.wallet?.account.address!==a.address||ton.wallet.account.chain!=="-239")return;
  ++seq.current;running.current=false;restored.current=true;
  // Admission is emitted only after the existing native session + server proof
  // + resume RPC have all succeeded. No browser storage flag grants access.
  publish({actor:a.actor,formal:"allowed",phase:"ready",admission:a,expiresAt:Date.now()+30*60_000});
 },[ton,publish]);
 const logout=useCallback(async()=>{
  clear();
  try{await supabase.rpc("v4_ops_wallet_clear")}catch{/* native logout still required */}
  const r=await supabase.auth.signOut({scope:"local"});if(r.error)throw r.error;
  if(ton.connected)await ton.disconnect();
 },[clear,ton]);
 const check=useCallback(async(background=false)=>{
  if(!mounted.current||running.current||loginPending.current)return;
  running.current=true;const id=++seq.current,old=ref.current;
  const live=()=>mounted.current&&id===seq.current;
  const write=(v:AdminSessionView)=>{if(live())publish(v)};
  const retry=()=>{if(live())write({...ref.current,formal:ref.current.formal==="allowed"?"allowed":"unavailable",phase:ref.current.admission?"ready":"retry"})};
  if(!background&&!old.admission)write({...old,phase:"checking",formal:old.formal==="allowed"?"allowed":"checking"});
  try{
   // Restore TON bridge and native Auth concurrently. A fresh browser with no
   // local native session must not wait on a remote getUser request.
   const bridge=withAdminReadDeadline(()=>ton.connectionRestored,8000).then(()=>true,()=>false);
   const native=await withAdminReadDeadline(()=>retryAdminRead(()=>supabase.auth.getSession()),8000);
   if(!live())return;
   if(native.error){if(adminSessionRejected(native.error))write({...initialAdminSession,formal:"denied",phase:"ready"});else retry();return}
   const token=native.data.session?.access_token;
   if(!token){write({...initialAdminSession,formal:"denied",phase:"ready"});return}
   // An explicit JWT avoids taking the SDK storage/refresh lock a second time.
   // The actual server getUser result, not the cached user object, authorizes legacy reads.
   // Native user and scoped server status are independent authenticated reads.
   // Start both immediately, alongside the TON bridge, rather than serially.
   const {user,extended}=await parallelAdminIdentityReads(
    ()=>withAdminReadDeadline(()=>retryAdminRead(()=>supabase.auth.getUser(token)),8000),
    ()=>withAdminReadDeadline(()=>retryAdminRead(()=>readAdminProof("v4_ops_fast_session_status",token)),8000)
   );
   if(!live())return;
   if(user.error){if(adminSessionRejected(user.error))write({...initialAdminSession,formal:"denied",phase:"ready"});else retry();return}
   if(!user.data.user||user.data.user.is_anonymous!==false){write({...initialAdminSession,formal:"denied",phase:"ready"});return}
   const actor=user.data.user.id;
   const same=ref.current.actor===actor;
   write({...ref.current,actor,formal:"allowed",admission:same?ref.current.admission:null,expiresAt:same?ref.current.expiresAt:0});
   if(!await bridge){retry();return}restored.current=true;
   if(!live())return;
   const account=ton.wallet?.account;
   if(!account||account.chain!=="-239"){write({...ref.current,admission:null,expiresAt:0,phase:"ready"});return}
   if(!live())return;
   if(extended.error){if(adminSessionRejected(extended.error))write({...ref.current,admission:null,expiresAt:0,phase:"ready"});else retry();return}
   const stillSame=()=>ton.wallet?.account.address===account.address&&ton.wallet?.account.chain==="-239";
   if(extended.data?.scoped===true){
    const expires=Date.parse(String(extended.data?.expires_at??""));
    if(stillSame()&&matchesAdminWalletProof(extended.data,account)&&Number.isFinite(expires)&&expires>Date.now())write({...ref.current,phase:"ready",admission:{actor,address:account.address,fast:true,walletOnly:extended.data.wallet_only===true},expiresAt:expires});
    else write({...ref.current,phase:"ready",admission:null,expiresAt:0});
    return;
   }
   const proof=await withAdminReadDeadline(()=>retryAdminRead(()=>readAdminProof("v4_ops_wallet_status",token)),8000);
   if(!live())return;
   if(proof.error){if(adminSessionRejected(proof.error))write({...ref.current,phase:"ready",admission:null,expiresAt:0});else retry();return}
   if(!stillSame()||!matchesAdminWalletProof(proof.data,account)){write({...ref.current,phase:"ready",admission:null,expiresAt:0});return}
   // Do not reopen a non-fast session in background. The original short
   // proof and operation gates stay authoritative.
   if(background){write({...ref.current,phase:"ready",...(ref.current.admission?.fast?{admission:null,expiresAt:0}:{})});return}
   const opened=await supabase.rpc("v4_ops_resume_session");
   if(!live())return;
   if(opened.error){if(adminSessionRejected(opened.error))write({...ref.current,phase:"ready",admission:null,expiresAt:0});else retry();return}
   if(opened.data===true&&stillSame())write({...ref.current,phase:"ready",admission:{actor,address:account.address},expiresAt:Date.now()+30*60_000});
   else write({...ref.current,phase:"ready",admission:null,expiresAt:0});
  }catch(e){if(live()){if(adminSessionRejected(e))write({...initialAdminSession,formal:"denied",phase:"ready"});else retry()}}
  finally{if(live())running.current=false}
 },[ton,publish]);
 const restore=useCallback(()=>check(false),[check]);
 useEffect(()=>{
  mounted.current=true;
  // StrictMode cleanup cancels this initial scheduling before a second mount.
  const initial=window.setTimeout(()=>void check(),0);
  let nativeSessionId:string|null=null;
  const sub=supabase.auth.onAuthStateChange((event,session)=>{
   if(!mounted.current)return;
   if(event==="SIGNED_OUT"){nativeSessionId=null;clear();return}
   let sid:string|null=null;
   try{const part=session?.access_token.split(".")[1];if(part){const jwt=JSON.parse(atob(part.replace(/-/g,"+").replace(/_/g,"/")));if(typeof jwt.session_id==="string")sid=jwt.session_id}}catch{/* JWT parsing is only invalidation, never authentication */}
   const changed=!!(sid&&nativeSessionId&&sid!==nativeSessionId);if(sid)nativeSessionId=sid;
   if(changed||ref.current.actor&&session?.user.id&&session.user.id!==ref.current.actor){clear();if(!loginPending.current)window.setTimeout(()=>void check(),0)}
   // Same-actor token refresh and route navigation never reopen admission.
  });
  const unsubscribe=ton.onStatusChange(current=>{
   if(!mounted.current||!restored.current||loginPending.current)return;
   const a=ref.current.admission;
   if(!a&&current?.account.chain==="-239"&&ref.current.formal==="allowed"){void check();return}
   if(a&&(current?.account.address!==a.address||current?.account.chain!=="-239")){
    // Actual wallet change/exit invalidates shared admission, not a missing
    // unrelated customer proof. Do not disconnect the newly selected wallet.
    clear();const invalidated=seq.current;void Promise.resolve(supabase.rpc("v4_ops_wallet_clear")).then(()=>{if(mounted.current&&seq.current===invalidated)return supabase.auth.signOut({scope:"local"})}).catch(()=>{});
   }
  });
  let last=0;
  const touch=(e:Event)=>{
   if(!e.isTrusted||document.visibilityState!=="visible"||!ref.current.admission?.fast||Date.now()-last<30000)return;
   last=Date.now();void Promise.resolve(supabase.rpc("v4_ops_fast_session_touch")).then(()=>check(true)).catch(()=>{});
  };
  window.addEventListener("pointerdown",touch);window.addEventListener("keydown",touch);
  const poll=window.setInterval(()=>{if(document.visibilityState==="visible"&&(ref.current.actor||ref.current.phase==="retry"))void check(!!ref.current.admission)},30000);
  const clock=window.setInterval(()=>setNow(Date.now()),1000);
  return()=>{mounted.current=false;++seq.current;running.current=false;window.clearTimeout(initial);sub.data.subscription.unsubscribe();unsubscribe();window.clearInterval(poll);window.clearInterval(clock);window.removeEventListener("pointerdown",touch);window.removeEventListener("keydown",touch)};
 },[ton,check,clear]);
 const admission=visibleAdminAdmission(view,wallet?.account,now);
 const value=useMemo(()=>({view,admission,restore,accept,forgetWallet,beginLogin,finishLogin,logout}),[view,admission,restore,accept,forgetWallet,beginLogin,finishLogin,logout]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
