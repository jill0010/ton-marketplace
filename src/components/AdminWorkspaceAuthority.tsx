import {createContext,useContext,useCallback,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {useAdminSession} from "./AdminSessionProvider";
import {supabase,ROOT_ADMIN_UID} from "../lib/supabase";
import {adminNativeScope,type AdminNativeScope} from "../lib/admin-native-scope";
import type {AdminWalletAdmission} from "../lib/admin-wallet-admission";
import {sameAdminAuthority,runBoundAdmin} from "../lib/admin-operation-scope";
import {runWorkspaceRpc,type WorkspaceLease} from "../lib/admin-workspace-rpc";
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";
async function read(){const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session}
async function send(name:string,body:string,token:string){
 const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body,signal:AbortSignal.timeout(10000)});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw Object.assign(Error(typeof data?.message==="string"?data.message:"Workspace RPC rejected"),{status:r.status,code:data?.code});
 return data;
}
const Context=createContext<WorkspaceLease|null>(null);
export function AdminWorkspaceAuthority({admission,children}:{admission?:AdminWalletAdmission;children:ReactNode}){
 const {captureAdmission}=useAdminSession();
 const [initial]=useState(admission),[lease,setLease]=useState<WorkspaceLease|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  let active=true,sealed=false,expected:AdminNativeScope|null=null,observed:AdminNativeScope|null|undefined,admitted=()=>true,off=()=>{};
  const invalidate=()=>{sealed=true;if(active){setLease(null);setFailed(true)}};
  const live=()=>active&&!sealed&&admitted()&&!!expected&&expected.expiresAt>Date.now();
  const start=async()=>{
   try{
    if(initial)admitted=captureAdmission(initial);
    off=subscribeAdminInvalidation(invalidate);
    const next=adminNativeScope(await read(),Date.now());
    if(!active||sealed||!next||observed!==undefined&&!sameAdminAuthority(observed,next)||!admitted())throw Error("Workspace authority changed");
    if(initial?(next.actor!==initial.actor||next.key!==initial.sessionKey||next.aal!==initial.sessionAal):(next.actor!==ROOT_ADMIN_UID||next.aal!=="aal2"))throw Error("Workspace authority invalid");
    expected=next;setLease({expected:next,read,live,now:Date.now});
   }catch{if(active)invalidate()}
  };
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   if(!active||sealed)return;
   const next=adminNativeScope(session,Date.now());
   if(event==="SIGNED_OUT"||!next||expected&&!sameAdminAuthority(expected,next)||observed!==undefined&&!sameAdminAuthority(observed,next)){invalidate();return}
   observed=next;
  });
  void start();
  const tick=window.setInterval(()=>{if(expected&&!live())invalidate()},1000);
  return()=>{active=false;sealed=true;off();subscription.unsubscribe();window.clearInterval(tick)};
 },[initial,captureAdmission]);
 return lease?<Context.Provider value={lease}>{children}</Context.Provider>:<p role="status">{failed?"工作区授权已失效，请重新登录或重新验证。":"正在核对工作区授权…"}</p>;
}
export function useWorkspaceAuthority(){
 const lease=useContext(Context),lifetime=useRef({active:false,epoch:0});
 useLayoutEffect(()=>{const s=lifetime.current;s.active=true;++s.epoch;return()=>{s.active=false;++s.epoch}},[]);
 const capture=useCallback(()=>{
  const epoch=lifetime.current.epoch,live=()=>lifetime.current.active&&lifetime.current.epoch===epoch&&!!lease&&lease.live();
  if(!lease||!live())throw Error("ADMIN_SESSION_INVALID");
  return {...lease,live};
 },[lease]);
 const rpc=useCallback(async(name:string,args:Record<string,unknown>={})=>runWorkspaceRpc(capture(),name,args,send,exclusiveAdminAuth),[capture]);
 const run=useCallback(async<T,>(fn:(token:string)=>Promise<T>,write=false)=>{
  const c=capture(),op=()=>runBoundAdmin(c.expected,c.read,c.live,c.now,fn);
  return write?exclusiveAdminAuth(c.live,op):op();
 },[capture]);
 return {rpc,run,capture};
}
