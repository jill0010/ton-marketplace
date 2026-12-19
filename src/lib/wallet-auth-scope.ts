import {nativeSessionScope,type AdminNativeScope} from "./admin-native-scope.ts";
import {sameAdminAuthority} from "./admin-operation-scope.ts";
// Local continuity only: no wallet ownership, role or payment authorization.
export function createWalletAuthScope(now:()=>number,invalidate:()=>void){
 let observed:AdminNativeScope|null=null,epoch=0;
 const clear=()=>{observed=null;++epoch;invalidate()};
 function event(kind:string,session:unknown){
  const next=nativeSessionScope(session,now(),true);
  if(kind==="SIGNED_OUT"||!next){if(observed||kind==="SIGNED_OUT")clear();return}
  if(observed&&(observed.expiresAt<=now()||!sameAdminAuthority(observed,next)))clear();
  observed=next;
 }
 function capture(session:unknown,generation:number){
  const next=nativeSessionScope(session,now(),true);
  if(generation!==epoch||!next||observed&&(!sameAdminAuthority(observed,next)||observed.expiresAt<=now()))throw Error("Wallet Auth scope changed");
  observed=next;return {scope:next,generation};
 }
 function current(binding:{scope:AdminNativeScope;generation:number}){
  return binding.generation===epoch&&!!observed&&observed.expiresAt>now()&&sameAdminAuthority(binding.scope,observed);
 }
 function tick(){if(observed&&observed.expiresAt<=now())clear()}
 return {event,capture,current,tick,epoch:()=>epoch};
}
