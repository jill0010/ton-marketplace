import {nativeSessionScope,type AdminNativeScope} from "./admin-native-scope.ts";
import {sameAdminAuthority} from "./admin-operation-scope.ts";
// Local continuity only: never grants Telegram, wallet or asset authority.
export async function runBoundAnonymous<T>(before:unknown,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 const expected=nativeSessionScope(before,now(),true);
 if(!expected)throw Error("Anonymous operation invalidated");
 return runBoundAnonymousAuthority(expected,read,live,now,dispatch);
}
async function runBoundAnonymousAuthority<T>(expected:AdminNativeScope,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 if(!live())throw Error("Anonymous operation invalidated");
 const current=await read(),scope=nativeSessionScope(current,now(),true);
 if(!live()||!sameAdminAuthority(expected,scope)||!current||typeof (current as {access_token?:unknown}).access_token!=="string")throw Error("Anonymous session changed");
 // Capture the checked token, not a later SDK session lookup.
 const verify=async()=>{
  if(!live())throw Error("Anonymous operation invalidated");
  const after=nativeSessionScope(await read(),now(),true);
  if(!live()||!sameAdminAuthority(expected,after))throw Error("Anonymous session changed");
 };
 let result:T;
 try{result=await dispatch((current as {access_token:string}).access_token)}catch(error){await verify();throw error}
 await verify();
 return result;
}

// Page snapshot authority is bound to native actor/session/AAL and verified
// Telegram identity. These checks are local continuity, not server authority.
export function telegramPageKey(session:unknown,identity:unknown,now:number):string|null{
 const native=nativeSessionScope(session,now,true);
 return telegramAuthorityKey(native,identity,now);
}
function telegramAuthorityKey(native:AdminNativeScope|null,identity:unknown,now:number):string|null{
 const i=identity as {telegram_id?:unknown;verified_at?:unknown;expires_at?:unknown}|null|undefined;
 if(!native||typeof i?.telegram_id!=="string"||!/^[1-9][0-9]{0,19}$/.test(i.telegram_id)||typeof i.verified_at!=="string"||!Number.isFinite(Date.parse(i.verified_at))||typeof i.expires_at!=="string"||!(Date.parse(i.expires_at)>now))return null;
 // Exact server string: never round PostgreSQL microseconds to milliseconds.
 return JSON.stringify([native.key,native.aal,i.telegram_id,i.verified_at]);
}
// An identity returned by a successful scoped status read carries an
// in-memory observation, not a transferable token. No persistence or fallback.
export function createObservedTelegramAuthority<I extends object>(){
 const observations=new WeakMap<I,{native:AdminNativeScope;key:string}>();
 return {
  remember(identity:I,session:unknown,now:number):boolean{
   const native=nativeSessionScope(session,now,true),key=telegramAuthorityKey(native,identity,now);
   if(!native||!key)return false;
   observations.set(identity,{native,key});return true;
  },
  run<T>(identity:I,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
   const observed=observations.get(identity);
   if(!observed||telegramAuthorityKey(observed.native,identity,now())!==observed.key)throw Error("Telegram observation required");
   const valid=()=>live()&&telegramAuthorityKey(observed.native,identity,now())===observed.key;
   return runBoundAnonymousAuthority(observed.native,read,valid,now,dispatch);
  }
 };
}
export async function runBoundTelegramPage<S extends {key:string;native:unknown},T>(expected:string|null,read:()=>Promise<S>,live:()=>boolean,dispatch:(native:unknown,scope:S)=>Promise<T>):Promise<{value:T;scope:S}>{
 if(!live())throw Error("Telegram operation invalidated");
 const before=await read();
 if(!live()||!before.key||(expected!==null&&expected!==before.key))throw Error("Telegram snapshot changed");
 const verify=async()=>{if(!live())throw Error("Telegram operation invalidated");const after=await read();if(!live()||after.key!==before.key)throw Error("Telegram snapshot changed");};
 let value:T;
 try{value=await dispatch(before.native,before)}catch(error){await verify();throw error}
 await verify();
 return {value,scope:before};
}

export function createTelegramChildFence(scopeKey:string,isScopeCurrent:(key:string)=>boolean){
 let generation=0,active=false,busy=false;
 return {
  mount(){++generation;active=true;busy=false},
  unmount(){++generation;active=false;busy=false},
  begin(){
   if(!active||busy||!scopeKey||!isScopeCurrent(scopeKey))return null;
   const seq=++generation;busy=true;
   const live=()=>active&&seq===generation&&isScopeCurrent(scopeKey);
   return {live,finish(){if(active&&seq===generation)busy=false}};
  }
 };
}
