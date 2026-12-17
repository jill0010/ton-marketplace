// Serialize the locked Auth SDK's shared storage operations across browser
// contexts. No steal, no unlocked fallback, no retry. The SDK's lock name
// remains storage-key specific; this is not the separate admin mutation lock.
// Explicit SDK 2.118.0 default: supabase-js forwards undefined options to
// GoTrueClient, where spreading options can override the Auth default.
export const SDK_AUTH_LOCK_ACQUIRE_TIMEOUT_MS=5000;
export function sdkAuthLockOptions<T>(lock:T){
 return {lock,lockAcquireTimeout:SDK_AUTH_LOCK_ACQUIRE_TIMEOUT_MS};
}
export type AuthLockOptions={mode:"exclusive";ifAvailable?:boolean;signal?:AbortSignal};
export type AuthLockRequest=<T>(name:string,options:AuthLockOptions,run:(lock:unknown)=>Promise<T>)=>Promise<T>;
export function createStrictAuthLock(request:AuthLockRequest,unavailable:()=>Error){
 return async function strictAuthLock<T>(name:string,acquireTimeout:number,run:()=>Promise<T>):Promise<T>{
  if(typeof name!=="string"||!name||typeof run!=="function"||!Number.isFinite(acquireTimeout))throw Error("Invalid Auth lock request");
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>|undefined,acquired=false,expired=false;
  if(acquireTimeout>0)timer=setTimeout(()=>{expired=true;controller.abort()},acquireTimeout);
  const clear=()=>{if(timer!==undefined){clearTimeout(timer);timer=undefined}};
  try{
   const options:AuthLockOptions=acquireTimeout===0?{mode:"exclusive",ifAvailable:true}:{mode:"exclusive",signal:controller.signal};
   return await request(name,options,async lock=>{
    clear();
    // A timeout or null lock can never grant access. In particular we do
    // not invoke the SDK callback after a late grant following cancellation.
    if(!lock||expired)throw unavailable();
    acquired=true;
    return await run();
   });
  }catch(error){
   if(expired&&!acquired)throw unavailable();
   throw error;
  }finally{clear()}
 };
}
