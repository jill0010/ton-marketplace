import {supabase} from "./supabase";
import {adminNativeScope} from "./admin-native-scope";
import {runBoundAdmin,requireAdminContinuity} from "./admin-operation-scope";
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "./admin-auth-coordination.mjs";
import {withAdminReadDeadline} from "./admin-session-recovery";
import type {WorkspaceLease} from "./admin-workspace-rpc";
import {adminTelegramMarker,readAdminTelegramCallback} from "./admin-telegram-marker";
const key="freegment-ops-telegram-state";
async function read(){const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session}
async function call(token:string,body:Record<string,unknown>){
 const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/functions/v1/v4-ops-telegram-login",{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 const data=await r.json();
 if(!r.ok||data?.success!==true)throw Error("管理员 Telegram 验证未确认，请重新验证管理会话。");
 return data;
}
export async function startOpsTelegram(c:WorkspaceLease){
 return exclusiveAdminAuth(c.live,async()=>{
  const r=await runBoundAdmin(c.expected,c.read,c.live,c.now,token=>call(token,{action:"start"}));
  if(typeof r.url!=="string")throw Error("无效授权地址");
  const u=new URL(r.url),state=u.searchParams.get("state")??"";
  if(u.origin!=="https://oauth.telegram.org"||u.pathname!=="/auth"||u.username||u.password||u.searchParams.getAll("state").length!==1)throw Error("无效授权地址");
  const current=await requireAdminContinuity(c.expected,c.read,c.live,c.now);
  if(!c.live())throw Error("管理会话已失效");
  sessionStorage.setItem(key,JSON.stringify(adminTelegramMarker(state,current,c.now())));
  window.location.assign(u.href);
 });
}
export function hasOpsTelegramMarker(){try{return !!sessionStorage.getItem(key)}catch{return false}}
export async function finishOpsTelegram(params:URLSearchParams,active:()=>boolean){
 // Consume the marker before any await. Never retry the code exchange.
 const value=sessionStorage.getItem(key);sessionStorage.removeItem(key);
 let sealed=false,observed:ReturnType<typeof adminNativeScope>|undefined,off=()=>{};
 const live=()=>active()&&!sealed;
 const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
  const next=adminNativeScope(session,Date.now());
  if(event==="SIGNED_OUT"||!next||observed!==undefined&&(!observed||observed.key!==next.key||observed.aal!==next.aal))sealed=true;
  observed=next;
 });
 try{
  off=subscribeAdminInvalidation(()=>{sealed=true});
  if(!live())throw Error("管理员 Telegram 授权已失效。");
  const c=readAdminTelegramCallback(value,params,await read(),Date.now());
  if(!live()||observed!==undefined&&(!observed||observed.key!==c.expected.key||observed.aal!==c.expected.aal))throw Error("管理会话已变化。");
  await exclusiveAdminAuth(live,()=>runBoundAdmin(c.expected,read,live,Date.now,token=>call(token,{action:"finish",state:c.state,code:c.code})));
  if(!live())throw Error("管理员 Telegram 授权已失效。");
 }finally{sealed=true;off();subscription.unsubscribe()}
}
