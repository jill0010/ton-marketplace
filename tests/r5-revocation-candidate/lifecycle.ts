// Candidate lifecycle orchestration. Caller is a trusted server, not a browser.
import type {Binding} from "./server.ts";
type Rpc=(name:string,args:Record<string,unknown>)=>Promise<{data:unknown;error:unknown}>;
type Ports={resolveCurrentVerifiedIdentity:()=>Promise<Binding|null>;rpc:Rpc;finishTelegramLogout:(binding:Binding)=>Promise<boolean>};
const same=(a:Binding,b:Binding)=>a.p_actor===b.p_actor&&a.p_session===b.p_session&&a.p_id===b.p_id&&a.p_verified_at===b.p_verified_at;
// Run only after the existing OIDC callback has independently verified and persisted identity.
export async function registerVerifiedLogin(p:Ports){
 try{
  const b=await p.resolveCurrentVerifiedIdentity();if(!b)return false;
  const r=await p.rpc("r5_register_verified_wallet_session",b);
  const current=await p.resolveCurrentVerifiedIdentity();
  return !r.error&&r.data===true&&!!current&&same(b,current);
 }catch{return false}
}
// Close wallet authority before deleting identity. If closure fails, do not report logout.
export async function closeThenLogout(p:Ports):Promise<"closed"|"unconfirmed">{
 try{
  const b=await p.resolveCurrentVerifiedIdentity();if(!b)return "unconfirmed";
  const r=await p.rpc("r5_close_wallet_session",b);
  if(r.error||r.data!==true)return "unconfirmed";
  // Adapter must delete exactly this revision (compare-and-delete), never a newer login.
  return await p.finishTelegramLogout(b)?"closed":"unconfirmed";
 }catch{return "unconfirmed"}
}
