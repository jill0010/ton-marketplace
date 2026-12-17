import {nativeSessionScope} from "./admin-native-scope.ts";
import {sameAdminAuthority} from "./admin-operation-scope.ts";
// Local continuity only: never grants Telegram, wallet or asset authority.
export async function runBoundAnonymous<T>(before:unknown,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 const expected=nativeSessionScope(before,now(),true);
 if(!expected||!live())throw Error("Anonymous operation invalidated");
 const current=await read(),scope=nativeSessionScope(current,now(),true);
 if(!live()||!sameAdminAuthority(expected,scope)||!current||typeof (current as {access_token?:unknown}).access_token!=="string")throw Error("Anonymous session changed");
 // Capture the checked token, not a later SDK session lookup.
 const result=await dispatch((current as {access_token:string}).access_token);
 if(!live())throw Error("Anonymous operation invalidated");
 const after=nativeSessionScope(await read(),now(),true);
 if(!live()||!sameAdminAuthority(expected,after))throw Error("Anonymous session changed");
 return result;
}

// Page snapshot authority is bound to native actor/session/AAL and verified
// Telegram identity. These checks are local continuity, not server authority.
export function telegramPageKey(session:unknown,identity:unknown,now:number):string|null{
 const native=nativeSessionScope(session,now,true);
 const i=identity as {telegram_id?:unknown;expires_at?:unknown}|null|undefined;
 if(!native||typeof i?.telegram_id!=="string"||!/^\d{1,20}$/.test(i.telegram_id)||typeof i.expires_at!=="string"||!(Date.parse(i.expires_at)>now))return null;
 return JSON.stringify([native.key,native.aal,i.telegram_id]);
}
export async function runBoundTelegramPage<S extends {key:string;native:unknown},T>(expected:string|null,read:()=>Promise<S>,live:()=>boolean,dispatch:(native:unknown)=>Promise<T>):Promise<{value:T;scope:S}>{
 if(!live())throw Error("Telegram operation invalidated");
 const before=await read();
 if(!live()||!before.key||(expected!==null&&expected!==before.key))throw Error("Telegram snapshot changed");
 const verify=async()=>{if(!live())throw Error("Telegram operation invalidated");const after=await read();if(!live()||after.key!==before.key)throw Error("Telegram snapshot changed");};
 let value:T;
 try{value=await dispatch(before.native)}catch(error){await verify();throw error}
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
