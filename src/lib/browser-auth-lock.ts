import {NavigatorLockAcquireTimeoutError} from "@supabase/supabase-js";
import {createStrictAuthLock,sdkAuthLockOptions,type AuthLockRequest} from "./strict-auth-lock";
// The pinned Auth 2.118.0 still honors an explicit lock option. Its built-in
// navigatorLock can steal a held lock on timeout; this adapter never does.
// Unsupported browser coordination fails closed for this formal client.
const request:AuthLockRequest=(name,options,run)=>{
 if(!globalThis.isSecureContext||!globalThis.navigator?.locks)throw Error("Secure browser Auth coordination unavailable");
 return globalThis.navigator.locks.request(name,options,run);
};
export const strictBrowserAuthLock=createStrictAuthLock(request,()=>new NavigatorLockAcquireTimeoutError("Browser Auth lock unavailable"));

// Shared options are used unchanged by the app and real-browser fixture.
export const strictBrowserAuthOptions=Object.freeze(sdkAuthLockOptions(strictBrowserAuthLock));
