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
