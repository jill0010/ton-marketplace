import {useEffect,useState,type ReactNode} from "react";
import {WorkspaceAuthorityContext} from "../lib/admin-workspace-context";
import {useAdminSession} from "./AdminSessionProvider";
import {supabase,ROOT_ADMIN_UID} from "../lib/supabase";
import {adminNativeScope,type AdminNativeScope} from "../lib/admin-native-scope";
import type {AdminWalletAdmission} from "../lib/admin-wallet-admission";
import {sameAdminAuthority} from "../lib/admin-operation-scope";
import type {WorkspaceLease} from "../lib/admin-workspace-rpc";
import {subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";
async function read(){const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session}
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
 return lease?<WorkspaceAuthorityContext.Provider value={lease}>{children}</WorkspaceAuthorityContext.Provider>:<p role="status">{failed?"工作区授权已失效，请重新登录或重新验证。":"正在核对工作区授权…"}</p>;
}
