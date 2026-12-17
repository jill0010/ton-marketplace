import {adminNativeScope,sameAdminNativeSession,type AdminNativeScope} from "./admin-native-scope.ts";
// Local continuity only. Server authorization remains mandatory.
export function sameAdminAuthority(a:AdminNativeScope|null,b:AdminNativeScope|null):boolean{
 return !!a&&!!b&&sameAdminNativeSession(a,b)&&a.aal===b.aal;
}
export function sameAdminLoginOrigin(before:unknown,after:unknown,now:number):boolean{
 if(before===null&&after===null)return true;
 return sameAdminAuthority(adminNativeScope(before,now),adminNativeScope(after,now));
}
export async function requireAdminContinuity(expected:AdminNativeScope,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number):Promise<AdminNativeScope>{
 if(!live())throw Error("Admin operation invalidated");
 const current=adminNativeScope(await read(),now());
 if(!live()||!current||!sameAdminAuthority(expected,current))throw Error("Admin session changed");
 return current;
}
export function adminWalletCurrent(account:{address:string;chain:string}|null|undefined,address:string):boolean{
 return account?.address===address&&account.chain==="-239";
}
