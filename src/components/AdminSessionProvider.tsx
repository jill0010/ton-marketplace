import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {useTonConnectUI,useTonWallet} from "@tonconnect/ui-react";
import {supabase} from "../lib/supabase";
import {matchesAdminWalletProof,type AdminWalletAdmission} from "../lib/admin-wallet-admission";
import {adminSessionRejected,retryAdminRead,withAdminReadDeadline,parallelAdminIdentityReads} from "../lib/admin-session-recovery";
import {initialAdminSession,visibleAdminAdmission,type AdminSessionView} from "../lib/admin-session-view";
import {adminNativeScope,type AdminNativeScope} from "../lib/admin-native-scope";
import {sameAdminAuthority,requireAdminContinuity,adminWalletCurrent} from "../lib/admin-operation-scope";
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs";
// All scoped RPCs reuse an explicitly captured native bearer; no mutation retries.
// Never send a service key or retry an authorization rejection.
async function scopedAdminRpc(name:"v4_ops_fast_session_status"|"v4_ops_wallet_status"|"v4_ops_resume_session"|"v4_ops_wallet_clear"|"v4_ops_fast_session_touch",token:string){
 const res=await fetch(import.meta.env.VITE_SUPABASE_URL+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:"{}",signal:AbortSignal.timeout(10000)}).catch(()=>{throw Object.assign(new Error("Admin proof read unavailable"),{name:"FunctionsFetchError"})});
 const body=await res.json().catch(()=>null);
 return res.ok?{data:body,error:null}:{data:null,error:{status:res.status,code:body?.code,message:body?.message}};
}
async function readNativeSession(){
 const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);
 if(r.error)throw r.error;
 return r.data.session;
}
type Shared={view:AdminSessionView;admission:AdminWalletAdmission|null;captureAdmission:(a:AdminWalletAdmission)=>()=>boolean;restore:()=>Promise<void>;accept:(a:AdminWalletAdmission)=>void;forgetWallet:()=>void;beginLogin:()=>void;finishLogin:()=>void;logout:()=>Promise<void>};
const Context=createContext<Shared|null>(null);
export function useAdminSession(){const ctx=useContext(Context);if(!ctx)throw Error("AdminSessionProvider is required");return ctx}
export function AdminSessionProvider({children}:{children:ReactNode}){
 const [ton]=useTonConnectUI(),wallet=useTonWallet();
 const [view,setView]=useState(initialAdminSession),ref=useRef(initialAdminSession),seq=useRef(0),mounted=useRef(false),restored=useRef(false),running=useRef(false),loginPending=useRef(false),nativeScope=useRef<AdminNativeScope|null>(null),closing=useRef(false),externallySealed=useRef(false),authorityEpoch=useRef(0),[now,setNow]=useState(()=>Date.now());
 const publish=useCallback((v:AdminSessionView)=>{
  const old=ref.current,a=old.admission,b=v.admission;
  if(old.formal!==v.formal||old.actor!==v.actor||a?.sessionKey!==b?.sessionKey||a?.sessionAal!==b?.sessionAal||a?.address!==b?.address||a?.walletOnly!==b?.walletOnly||a?.fast!==b?.fast||!!a!==!!b||(!!a&&old.expiresAt<=Date.now()))++authorityEpoch.current;
  ref.current=v;if(mounted.current)setView(v);
 },[]);
 const captureAdmission=useCallback((a:AdminWalletAdmission)=>{
  const epoch=authorityEpoch.current;
  if(ref.current.admission!==a)throw Error("Admin admission changed");
  const live=()=>{
   const current=visibleAdminAdmission(ref.current,ton.wallet?.account,Date.now()),native=nativeScope.current;
   return mounted.current&&!closing.current&&!loginPending.current&&!externallySealed.current&&epoch===authorityEpoch.current&&!!current&&current.actor===a.actor&&current.address===a.address&&current.sessionKey===a.sessionKey&&current.sessionAal===a.sessionAal&&current.walletOnly===a.walletOnly&&!!native&&native.actor===a.actor&&native.key===a.sessionKey&&native.aal===a.sessionAal&&native.expiresAt>Date.now();
  };
  if(!live())throw Error("Admin admission unavailable");
  return live;
 },[ton]);
 const clear=useCallback(()=>{++authorityEpoch.current;++seq.current;running.current=false;publish({...initialAdminSession,formal:"denied",phase:"ready"})},[publish]);
 const forgetWallet=useCallback(()=>{++authorityEpoch.current;++seq.current;running.current=false;publish({...ref.current,admission:null,expiresAt:0,phase:"ready"})},[publish]);
 const beginLogin=useCallback(()=>{loginPending.current=true;externallySealed.current=false;forgetWallet()},[forgetWallet]);
 const finishLogin=useCallback(()=>{loginPending.current=false},[]);
 const accept=useCallback((a:AdminWalletAdmission)=>{
  if(!mounted.current||closing.current||externallySealed.current||!a.sessionKey||!adminWalletCurrent(ton.wallet?.account,a.address))return;
  const id=++seq.current;running.current=false;
  void (async()=>{
   try{
    const next=adminNativeScope(await readNativeSession(),Date.now());
    if(!mounted.current||id!==seq.current||closing.current||externallySealed.current||!next||next.key!==a.sessionKey||next.actor!==a.actor||next.aal!==a.sessionAal||!adminWalletCurrent(ton.wallet?.account,a.address))return;
    nativeScope.current=next;restored.current=true;
    publish({actor:a.actor,formal:"allowed",phase:"ready",admission:a,expiresAt:Math.min(next.expiresAt,Date.now()+30*60_000)});
   }catch{if(mounted.current&&id===seq.current)clear()}
  })();
 },[ton,publish,clear]);
 const closeScoped=useCallback(async(disconnect:boolean)=>{
  if(closing.current)return;
  const expected=nativeScope.current,address=ton.wallet?.account.address;
  closing.current=true;clear();const id=seq.current;
  const live=()=>mounted.current&&id===seq.current&&!loginPending.current;
  try{await exclusiveAdminAuth(live,async()=>{
   if(!expected)throw Error("No confirmed session to close");
   const session=await readNativeSession();
   if(!live()||!sameAdminAuthority(expected,adminNativeScope(session,Date.now()))||!session)throw Error("Session changed");
   try{await scopedAdminRpc("v4_ops_wallet_clear",session.access_token)}catch{/* native logout still required, for the same session only */}
   await requireAdminContinuity(expected,readNativeSession,live,Date.now);
   const r=await supabase.auth.signOut({scope:"local"});if(r.error)throw r.error;
   // SIGNED_OUT invalidates the generation. Never disconnect a new wallet or
   // an active replacement native session after the old logout returns.
   if(disconnect&&address&&mounted.current&&!loginPending.current&&await readNativeSession()===null&&adminWalletCurrent(ton.wallet?.account,address)&&!nativeScope.current)await ton.disconnect();
  })}finally{closing.current=false}
 },[clear,ton]);
 const logout=useCallback(()=>closeScoped(true),[closeScoped]);
 const check=useCallback(async(background=false)=>{
  if(!mounted.current||running.current||loginPending.current||closing.current||externallySealed.current)return;
  running.current=true;const id=++seq.current,old=ref.current;
  const live=()=>mounted.current&&id===seq.current;
  const write=(v:AdminSessionView)=>{if(live())publish(v)};
  const retry=()=>{if(live())write({...initialAdminSession,formal:"unavailable",phase:"retry"})};
  if(!background&&!old.admission)write({...old,phase:"checking",formal:old.formal==="allowed"?"allowed":"checking"});
  try{
   // Restore TON bridge and native Auth concurrently. A fresh browser with no
   // local native session must not wait on a remote getUser request.
   const bridge=withAdminReadDeadline(()=>ton.connectionRestored,8000).then(()=>true,()=>false);
   const native=await withAdminReadDeadline(()=>retryAdminRead(()=>supabase.auth.getSession()),8000);
   if(!live())return;
   if(native.error){if(adminSessionRejected(native.error))write({...initialAdminSession,formal:"denied",phase:"ready"});else retry();return}
   const token=native.data.session?.access_token,origin=adminNativeScope(native.data.session,Date.now());
   if(!token||!origin){write({...initialAdminSession,formal:"denied",phase:"ready"});return}
   if(nativeScope.current&&!sameAdminAuthority(nativeScope.current,origin)){clear();return}
   nativeScope.current=origin;
   const confirm=async()=>{
    try{const next=await requireAdminContinuity(origin,readNativeSession,live,Date.now);nativeScope.current=next;return true}
    catch{if(live())clear();return false}
   };
   // An explicit JWT avoids taking the SDK storage/refresh lock a second time.
   // The actual server getUser result, not the cached user object, authorizes legacy reads.
   // Native user and scoped server status are independent authenticated reads.
   // Start both immediately, alongside the TON bridge, rather than serially.
   const {user,extended}=await parallelAdminIdentityReads(
    ()=>withAdminReadDeadline(()=>retryAdminRead(()=>supabase.auth.getUser(token)),8000),
    ()=>withAdminReadDeadline(()=>retryAdminRead(()=>scopedAdminRpc("v4_ops_fast_session_status",token)),8000)
   );
   if(!live())return;
   if(user.error){if(adminSessionRejected(user.error))write({...initialAdminSession,formal:"denied",phase:"ready"});else retry();return}
   if(!user.data.user||user.data.user.is_anonymous!==false){write({...initialAdminSession,formal:"denied",phase:"ready"});return}
   const actor=user.data.user.id;
   if(actor!==origin.actor){clear();return}
   if(!await confirm())return;
   const same=ref.current.actor===actor&&ref.current.admission?.sessionKey===origin.key&&ref.current.admission?.sessionAal===origin.aal;
   write({...ref.current,actor,formal:"allowed",admission:same?ref.current.admission:null,expiresAt:same?ref.current.expiresAt:0});
   if(!await bridge){if(await confirm())retry();return}
   if(!await confirm())return;restored.current=true;
   const account=ton.wallet?.account;
   if(!account||account.chain!=="-239"){write({...ref.current,admission:null,expiresAt:0,phase:"ready"});return}
   if(!live())return;
   if(extended.error){if(adminSessionRejected(extended.error))write({...ref.current,admission:null,expiresAt:0,phase:"ready"});else retry();return}
   const stillSame=()=>ton.wallet?.account.address===account.address&&ton.wallet?.account.chain==="-239";
   if(extended.data?.scoped===true){
    const expires=Date.parse(String(extended.data?.expires_at??""));
    if(stillSame()&&matchesAdminWalletProof(extended.data,account)&&Number.isFinite(expires)&&expires>Date.now())write({...ref.current,phase:"ready",admission:{actor,address:account.address,fast:true,walletOnly:extended.data.wallet_only===true,sessionKey:origin.key,sessionAal:origin.aal},expiresAt:Math.min(expires,nativeScope.current?.expiresAt??0)});
    else write({...ref.current,phase:"ready",admission:null,expiresAt:0});
    return;
   }
   const proof=await withAdminReadDeadline(()=>retryAdminRead(()=>scopedAdminRpc("v4_ops_wallet_status",token)),8000);
   if(!await confirm())return;
   if(proof.error){if(adminSessionRejected(proof.error))write({...ref.current,phase:"ready",admission:null,expiresAt:0});else retry();return}
   if(!stillSame()||!matchesAdminWalletProof(proof.data,account)){write({...ref.current,phase:"ready",admission:null,expiresAt:0});return}
   // Do not reopen a non-fast session in background. The original short
   // proof and operation gates stay authoritative.
   if(background){write({...ref.current,phase:"ready",...(ref.current.admission?.fast?{admission:null,expiresAt:0}:{})});return}
   if(!await confirm()||!stillSame())return;
   const opened=await scopedAdminRpc("v4_ops_resume_session",token);
   if(!await confirm())return;
   if(opened.error){if(adminSessionRejected(opened.error))write({...ref.current,phase:"ready",admission:null,expiresAt:0});else retry();return}
   if(opened.data===true&&stillSame())write({...ref.current,phase:"ready",admission:{actor,address:account.address,sessionKey:origin.key,sessionAal:origin.aal},expiresAt:Math.min(nativeScope.current?.expiresAt??0,Date.now()+30*60_000)});
   else write({...ref.current,phase:"ready",admission:null,expiresAt:0});
  }catch(e){if(live()){if(adminSessionRejected(e))write({...initialAdminSession,formal:"denied",phase:"ready"});else retry()}}
  finally{if(live())running.current=false}
 },[ton,publish,clear]);
 const restore=useCallback(()=>{externallySealed.current=false;return check(false)},[check]);
 useEffect(()=>{
  mounted.current=true;
  // StrictMode cleanup cancels this initial scheduling before a second mount.
  const initial=window.setTimeout(()=>void check(),0);
  let recheck:number|undefined;
  let offCoordination=()=>{};
  try{offCoordination=subscribeAdminInvalidation(()=>{externallySealed.current=true;nativeScope.current=null;clear()})}catch{/* Mutations fail closed if coordination is unavailable. */}
  const sub=supabase.auth.onAuthStateChange((event,session)=>{
   if(!mounted.current)return;
   const next=adminNativeScope(session,Date.now()),previous=nativeScope.current;
   nativeScope.current=next;
   if(recheck!==undefined){window.clearTimeout(recheck);recheck=undefined}
   if(event==="SIGNED_OUT"||!next){clear();return}
   if(previous&&!sameAdminAuthority(previous,next)||ref.current.actor&&ref.current.actor!==next.actor){
    clear();if(!loginPending.current&&!closing.current)recheck=window.setTimeout(()=>void check(),0);
   }
   // A same-scope refresh can update the local bound token lifetime, not grant authority.
  });
  const unsubscribe=ton.onStatusChange(current=>{
   if(!mounted.current||!restored.current||loginPending.current)return;
   const a=ref.current.admission;
   if(!a&&current?.account.chain==="-239"&&ref.current.formal==="allowed"){void check();return}
   if(a&&(current?.account.address!==a.address||current?.account.chain!=="-239")){
    // Actual wallet change/exit invalidates shared admission, not a missing
    // unrelated customer proof. Do not disconnect the newly selected wallet.
    void closeScoped(false).catch(()=>{});
   }
  });
  let last=0;
  const touch=(e:Event)=>{
   if(!e.isTrusted||document.visibilityState!=="visible"||!ref.current.admission?.fast||Date.now()-last<30000)return;
   const expected=nativeScope.current,id=seq.current;
   if(!expected||closing.current||loginPending.current)return;
   last=Date.now();void (async()=>{
    const session=await readNativeSession();
    if(!mounted.current||id!==seq.current||!sameAdminAuthority(expected,adminNativeScope(session,Date.now()))||!session)return;
    await scopedAdminRpc("v4_ops_fast_session_touch",session.access_token);
    if(mounted.current&&id===seq.current)void check(true);
   })().catch(()=>{});
  };
  window.addEventListener("pointerdown",touch);window.addEventListener("keydown",touch);
  const poll=window.setInterval(()=>{if(document.visibilityState==="visible"&&(ref.current.actor||ref.current.phase==="retry"))void check(!!ref.current.admission)},30000);
  const clock=window.setInterval(()=>{const time=Date.now();setNow(time);if(nativeScope.current&&time>=nativeScope.current.expiresAt){nativeScope.current=null;clear()}},1000);
  return()=>{mounted.current=false;++authorityEpoch.current;++seq.current;running.current=false;window.clearTimeout(initial);offCoordination();if(recheck!==undefined)window.clearTimeout(recheck);sub.data.subscription.unsubscribe();unsubscribe();window.clearInterval(poll);window.clearInterval(clock);window.removeEventListener("pointerdown",touch);window.removeEventListener("keydown",touch)};
 },[ton,check,clear,closeScoped]);
 const admission=visibleAdminAdmission(view,wallet?.account,now);
 const value=useMemo(()=>({view,admission,captureAdmission,restore,accept,forgetWallet,beginLogin,finishLogin,logout}),[view,admission,captureAdmission,restore,accept,forgetWallet,beginLogin,finishLogin,logout]);
 return <Context.Provider value={value}>{children}</Context.Provider>;
}
