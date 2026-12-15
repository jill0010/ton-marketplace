// Read retry is opt-in. Never use for writes, external delivery or payments.
function details(value:unknown){
 const e=value&&typeof value==="object"?value as {name?:unknown;message?:unknown;status?:unknown;code?:unknown;context?:{status?:unknown}}:{};
 return {name:String(e.name??""),message:String(e.message??""),status:Number(e.status??e.context?.status??0),code:String(e.code??"")};
}
export function adminSessionRejected(value:unknown){
 const e=details(value);
 return e.name==="AuthSessionMissingError"||[401,403].includes(e.status)||e.code==="42501"||e.code==="PGRST301"||/^(ADMIN_ACCESS_DENIED|ADMIN_FAST_SESSION_EXPIRED|ADMIN_FRESH_PROOF_REQUIRED|ADMIN_MFA_REQUIRED|ADMIN_SESSION_INVALID|ADMIN_FORMAL_ACCOUNT_REQUIRED)$/.test(e.message);
}
export function adminReadTransient(value:unknown){
 const e=details(value);
 return !adminSessionRejected(value)&&(e.name==="FunctionsFetchError"||e.name==="AuthRetryableFetchError"||/failed to fetch|failed to send a request to the edge function|networkerror|network request failed/i.test(e.message)||[502,503,504].includes(e.status));
}
export async function retryAdminRead<T extends {error:unknown}>(load:()=>PromiseLike<T>,wait:()=>Promise<void>=()=>new Promise(resolve=>setTimeout(resolve,300))):Promise<T>{
 try{const first=await load();if(!first.error||!adminReadTransient(first.error))return first;}catch(e){if(!adminReadTransient(e))throw e;}
 await wait();return load();
}

// Bound read-only waits; this never retries or cancels mutations. Late read results are ignored.
export async function withAdminReadDeadline<T>(load:()=>PromiseLike<T>,ms:number):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([Promise.resolve().then(load),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(new Error("Admin read timed out"),{name:"FunctionsFetchError"})),ms)})])}finally{if(timer!==undefined)clearTimeout(timer)}
}

// Only read-only operations: both server identity checks start without waiting
// for the other. A rejection cannot be interpreted as verified admission.
export async function parallelAdminIdentityReads<U,S>(user:()=>Promise<U>,status:()=>Promise<S>):Promise<{user:U;extended:S}>{
 const [u,s]=await Promise.all([Promise.resolve().then(user),Promise.resolve().then(status)]);
 return {user:u,extended:s};
}

// A bounded, read-only visual snapshot is not a renewed permission grant.
// A confirmed denial or expired session must never retain the workspace.
export function adminWorkspaceReadMode({hasSnapshot,remaining,unavailable,lastSuccessAt,now}:{hasSnapshot:boolean;remaining:number;unavailable:boolean;lastSuccessAt:number;now:number}):"live"|"paused"|"hidden"{
 if(!hasSnapshot||remaining<=0)return "hidden";
 if(!unavailable)return "live";
 return lastSuccessAt>0&&now>=lastSuccessAt&&now-lastSuccessAt<=60000?"paused":"hidden";
}
