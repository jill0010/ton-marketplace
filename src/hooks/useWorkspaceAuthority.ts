import {useContext,useCallback,useLayoutEffect,useRef} from "react";
import {WorkspaceAuthorityContext} from "../lib/admin-workspace-context";
import {runBoundAdmin} from "../lib/admin-operation-scope";
import {runWorkspaceRpc} from "../lib/admin-workspace-rpc";
import {exclusiveAdminAuth} from "../lib/admin-auth-coordination.mjs";
async function send(name:string,body:string,token:string){
 const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body,signal:AbortSignal.timeout(10000)});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw Object.assign(Error(typeof data?.message==="string"?data.message:"Workspace RPC rejected"),{status:r.status,code:data?.code});
 return data;
}
export function useWorkspaceAuthority(){
 const lease=useContext(WorkspaceAuthorityContext),lifetime=useRef({active:false,epoch:0});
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
