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

export async function checkedAdminBearer(expected:AdminNativeScope,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number):Promise<string>{
 if(!live())throw Error("Admin operation invalidated");
 const session=await read(),current=adminNativeScope(session,now());
 if(!live()||!sameAdminAuthority(expected,current)||!session||typeof (session as {access_token?:unknown}).access_token!=="string")throw Error("Admin session changed");
 return (session as {access_token:string}).access_token;
}
export async function runBoundAdmin<T>(expected:AdminNativeScope,read:()=>Promise<unknown>,live:()=>boolean,now:()=>number,dispatch:(token:string)=>Promise<T>):Promise<T>{
 const token=await checkedAdminBearer(expected,read,live,now);
 if(!live())throw Error("Admin operation invalidated");
 let result:T;
 try{result=await dispatch(token)}catch(error){await checkedAdminBearer(expected,read,live,now);throw error}
 await checkedAdminBearer(expected,read,live,now);
 if(!live())throw Error("Admin operation invalidated");
 return result;
}
export type AdminWalletStepStatus={mode:"disabled"|"observe"|"wallet";verified:boolean;expires_at?:string|null};
export function walletStepStatus(value:unknown):AdminWalletStepStatus{
 const s=value as Partial<AdminWalletStepStatus>|null;
 if(!s||!(s.mode==="disabled"||s.mode==="observe"||s.mode==="wallet")||typeof s.verified!=="boolean")throw Error("Wallet confirmation status unavailable");
 return s as AdminWalletStepStatus;
}
// All dependencies are injected, including the signature callback. No payment
// payload is accepted here. Server challenge/consume checks remain mandatory.
export async function runAdminWalletStep(d:{
 expected:AdminNativeScope;read:()=>Promise<unknown>;live:()=>boolean;now:()=>number;
 mode:"wallet"|"observe";address:string;allowExisting:boolean;
 status:(token:string)=>Promise<unknown>;
 challenge:(token:string)=>Promise<unknown>;
 sign:(text:string)=>Promise<unknown>;
 submit:(token:string,nonce:string,result:unknown)=>Promise<unknown>;
}):Promise<AdminWalletStepStatus>{
 const scoped=<T>(call:(token:string)=>Promise<T>)=>runBoundAdmin(d.expected,d.read,d.live,d.now,call);
 const status=walletStepStatus(await scoped(d.status));
 if(status.mode!==d.mode)throw Error("Wallet confirmation mode changed");
 if(d.allowExisting&&status.verified&&Date.parse(status.expires_at??"")>d.now())return status;
 const challenge=await scoped(d.challenge) as {nonce?:unknown;text?:unknown;wallet?:unknown}|null;
 if(!challenge||typeof challenge.nonce!=="string"||!/^[0-9a-f]{64}$/.test(challenge.nonce)||typeof challenge.text!=="string"||!challenge.text||challenge.wallet!==d.address)throw Error("Wallet challenge rejected");
 await checkedAdminBearer(d.expected,d.read,d.live,d.now);
 if(!d.live())throw Error("Admin operation invalidated");
 const result=await d.sign(challenge.text);
 const receipt=await scoped(token=>d.submit(token,challenge.nonce as string,result)) as {success?:unknown}|null;
 if(receipt?.success!==true)throw Error("Wallet receipt rejected");
 const checked=walletStepStatus(await scoped(d.status));
 if(checked.mode!==d.mode||!checked.verified||!(Date.parse(checked.expires_at??"")>d.now()))throw Error("Wallet receipt not confirmed");
 return checked;
}

export async function runAdminVerifiedWrite<T>(d:{
 expected:AdminNativeScope;read:()=>Promise<unknown>;live:()=>boolean;now:()=>number;
 mode:"wallet"|"mfa";verify:()=>Promise<number|null>;dispatch:(token:string)=>Promise<T>;
}):Promise<T>{
 await checkedAdminBearer(d.expected,d.read,d.live,d.now);
 if(!d.live())throw Error("Admin operation invalidated");
 const expires=await d.verify();
 // An AAL upgrade is a new authority, not permission to replay an old form.
 // The caller must obtain a new snapshot and explicitly submit again.
 if(d.mode==="mfa"&&d.expected.aal!=="aal2")throw Error("Refresh authorization and review the operation again");
 if(d.mode==="wallet"&&(expires===null||!Number.isSafeInteger(expires)||expires<=d.now()))throw Error("Wallet receipt expired");
 const live=()=>d.live()&&(d.mode!=="wallet"||expires!==null&&expires>d.now());
 return runBoundAdmin(d.expected,d.read,live,d.now,d.dispatch);
}

export function validAdminMfaCode(code:unknown):code is string{
 return typeof code==="string"&&/^[0-9]{6}$/.test(code);
}
export type AdminControlSnapshot={revision:number;paused:string[];updated_at:string};
export function readAdminControlSnapshot(value:unknown):AdminControlSnapshot{
 const s=value as Partial<AdminControlSnapshot>|null;
 if(!s||typeof s.revision!=="number"||!Number.isSafeInteger(s.revision)||s.revision<0||!Array.isArray(s.paused)||s.paused.some(x=>typeof x!=="string")||typeof s.updated_at!=="string")throw Error("Invalid control snapshot");
 return {revision:s.revision,paused:[...s.paused],updated_at:s.updated_at};
}
// The immutable intent is captured before verification; the server remains
// responsible for current revision, target authorization and atomic mutation.
export function adminControlIntent(snapshot:AdminControlSnapshot,key:string,reason:string,confirmation:string,requestId:string){
 const s=readAdminControlSnapshot(snapshot);
 if(!["all","checkout","listing","username","phone_number","gift","rate","negotiation"].includes(key)&&!/^item:0:[0-9a-f]{64}$/.test(key))throw Error("Invalid control target");
 const paused=!s.paused.includes(key),word=paused?"PAUSE":"RESUME";
 if(confirmation!==word||reason.trim().length<5||reason.length>500||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId))throw Error("Invalid control confirmation");
 return Object.freeze({action:"v4-set-control",scope:key,paused,reason:reason.trim(),revision:s.revision,requestId,confirmation:word});
}
