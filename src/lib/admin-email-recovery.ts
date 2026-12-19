import {adminNativeScope,type AdminNativeScope} from "./admin-native-scope.ts";
import {sameAdminAuthority,sameAdminLoginOrigin,requireAdminContinuity,runBoundAdmin} from "./admin-operation-scope.ts";
type SessionTokens={access_token:string;refresh_token:string};
function tokens(s:unknown):SessionTokens{
 const x=s as Partial<SessionTokens>|null;
 if(!x||typeof x.access_token!=="string"||!x.access_token||typeof x.refresh_token!=="string"||!x.refresh_token)throw Error("Admin session tokens unavailable");
 return {access_token:x.access_token,refresh_token:x.refresh_token};
}
// Caller owns the same-origin mutation lock. Candidate authentication must
// use an isolated ephemeral client, never the formal storage slot.
export async function runAdminEmailLogin(d:{
 actor:string;read:()=>Promise<unknown>;live:()=>boolean;now:()=>number;
 authenticate:()=>Promise<unknown>;establish:(tokens:SessionTokens)=>Promise<unknown>;
}):Promise<AdminNativeScope>{
 if(!d.live())throw Error("Admin login invalidated");
 const origin=await d.read();
 if(!d.live()||!sameAdminLoginOrigin(origin,origin,d.now()))throw Error("Admin login origin unavailable");
 const candidate=await d.authenticate(),expected=adminNativeScope(candidate,d.now());
 if(!d.live()||!expected||expected.actor!==d.actor)throw Error("Admin identity required");
 const t=tokens(candidate),before=await d.read();
 if(!d.live()||!sameAdminLoginOrigin(origin,before,d.now()))throw Error("Admin login origin changed");
 const established=adminNativeScope(await d.establish(t),d.now());
 if(!d.live()||!sameAdminAuthority(expected,established))throw Error("Admin login not confirmed");
 return requireAdminContinuity(expected,d.read,d.live,d.now);
}
export function localRecoveryToken(path:string,hash:string):string|null{
 if(path!=="/admin/reset-password")return null;
 const p=new URLSearchParams(hash.replace(/^#/,""));
 if(p.getAll("type").length!==1||p.get("type")!=="recovery"||p.getAll("access_token").length!==1||p.getAll("refresh_token").length!==1||!p.get("refresh_token"))return null;
 return p.get("access_token")||null;
}
// This is a local continuity fence, not proof of the server-side recovery
// method. Only the matching local callback plus SDK PASSWORD_RECOVERY event
// opens it; an existing root login or remote event alone cannot open it.
export function createAdminRecoveryGrant(actor:string,callbackToken:string|null,now:()=>number){
 const started=now(),deadline=started+15000;
 let pending=callbackToken,grant:AdminNativeScope|null=null,sealed=false;
 const invalidate=()=>{sealed=true;pending=null;grant=null};
 const timely=()=>{const t=now();return Number.isSafeInteger(t)&&t>=started&&t<deadline};
 return {
  observe(event:string,session:unknown){
   if(sealed)return;
   if(!grant&&!timely()){invalidate();return}
   const scope=adminNativeScope(session,now());
   if(event==="SIGNED_OUT"){invalidate();return}
   if(grant){
    if(!sameAdminAuthority(grant,scope))invalidate();
    return;
   }
   if(event!=="PASSWORD_RECOVERY"||!pending)return;
   const match=(session as {access_token?:unknown}|null)?.access_token===pending;
   pending=null;
   if(match&&scope?.actor===actor)grant=scope;else invalidate();
  },
  current(){if(!sealed&&(!grant&&!timely()||grant&&grant.expiresAt<=now()))invalidate();return grant},
  invalidate
 };
}
export async function runAdminRecoveryWrite<T>(d:{
 actor:string;expected:AdminNativeScope;read:()=>Promise<unknown>;live:()=>boolean;now:()=>number;
 update:(token:string)=>Promise<T>;
}):Promise<T>{
 if(d.expected.actor!==d.actor||d.expected.expiresAt<=d.now())throw Error("Recovery authority invalid");
 const live=()=>d.live()&&d.expected.expiresAt>d.now();
 return runBoundAdmin(d.expected,d.read,live,d.now,d.update);
}
