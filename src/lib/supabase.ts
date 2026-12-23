import { createClient } from "@supabase/supabase-js"
import { strictBrowserAuthOptions } from "./browser-auth-lock"
import {createAdminRecoveryGrant,localRecoveryToken} from "./admin-email-recovery"
import {subscribeAdminInvalidation} from "./admin-auth-coordination.mjs"

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error("Supabase configuration is missing")
}

export const ROOT_ADMIN_UID="0744f173-3f36-438f-b265-9cb3be95ad78"
// Capture the local callback before the SDK consumes the URL fragment.
// This build consumes a pre-existing Staging session only. All SDK transports
// (including background RPCs and anonymous ads) stay closed. The sole review
// request uses the origin-checked, fixed HTTP endpoint in ReviewRoutes.
const reviewOnly=import.meta.env.MODE==="w08-staging"
const transport=reviewOnly?{global:{fetch:async():Promise<never>=>{throw Error("W08_HOLD")}}}:{}
const recoveryPage=!reviewOnly&&typeof window!=="undefined"&&window.location.pathname==="/admin/reset-password";
export const adminRecoveryGrant=createAdminRecoveryGrant(ROOT_ADMIN_UID,recoveryPage?localRecoveryToken(window.location.pathname,window.location.hash):null,Date.now);

// 管理员及商城原有业务客户端
// 不指定 storageKey，恢复 Supabase 原来的默认存储位置
export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey,
  {
    ...transport,
    auth: {
      autoRefreshToken: !reviewOnly,
      persistSession: true,
      // Do not race SDK refresh commits against another tab signing out.
      // Preserve the original formal storage key; anonymous client unchanged.
      ...strictBrowserAuthOptions,
      // Telegram OIDC codes belong to the independent Telegram callback, not Supabase Auth.
      detectSessionInUrl: !reviewOnly && (typeof window === "undefined" || window.location.pathname !== "/telegram-login"),
    },
  }
)

if(recoveryPage){
 try{
  subscribeAdminInvalidation(()=>adminRecoveryGrant.invalidate());
  supabase.auth.onAuthStateChange((event,session)=>{adminRecoveryGrant.observe(event,session)});
 }catch{adminRecoveryGrant.invalidate()}
}

// A rejected email candidate must never overwrite or sign out the formal
// session. No shared storage, no refresh scheduler, no URL callback.
export async function authenticateAdminEmail(email:string,password:string){
 const isolated=createClient(supabaseUrl,supabasePublishableKey,{auth:{
  storageKey:"freegment-admin-email-candidate-"+crypto.randomUUID(),persistSession:false,autoRefreshToken:false,detectSessionInUrl:false
 }});
 try{
  const r=await isolated.auth.signInWithPassword({email,password});
  if(r.error||!r.data.session)throw Error("登录失败，请检查邮箱和密码。");
  return r.data.session;
 }finally{await isolated.auth.dispose()}
}

// 买家专用匿名认证客户端
export const anonymousSupabase = createClient(
  supabaseUrl,
  supabasePublishableKey,
  {
    ...transport,
    auth: {
      autoRefreshToken: !reviewOnly,
      persistSession: true,
      detectSessionInUrl: false,
      storageKey: "ton-marketplace-anonymous-auth",
    },
  }
)

let anonymousSessionFlight:ReturnType<typeof readAnonymousSession>|null=null;
export function ensureAnonymousSession(){
 if(!anonymousSessionFlight)anonymousSessionFlight=readAnonymousSession().finally(()=>{anonymousSessionFlight=null});
 return anonymousSessionFlight;
}
async function readAnonymousSession() {
  const {
    data: { session },
    error: sessionError,
  } = await anonymousSupabase.auth.getSession()

  if (sessionError) {
    throw new Error("Unable to read anonymous session")
  }

  if (session) {
    if (!session.user.is_anonymous) {
      throw new Error("Invalid anonymous session")
    }

    return session
  }

  const {
    data,
    error,
  } = await anonymousSupabase.auth.signInAnonymously()

  if (error || !data.session) {
    console.error("Anonymous sign-in failed:", error?.message)
    throw new Error("Unable to create anonymous session")
  }

  return data.session
}