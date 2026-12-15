import {anonymousSupabase,supabase} from "./supabase";
import {retryAdminRead} from "./admin-session-recovery";
import type {Language} from "./language-context";
export const adLanguages:readonly [Language,string][]=[["en","English"],["ru","Русский"],["ja","日本語"],["fr","Français"],["es","Español"],["zh","简体中文"],["zh-TW","繁體中文"],["ar","العربية"]];
export type AdContent={copy_status?:"translated"|"original";anonymous_cpc_enabled?:boolean;delivery_pin?:string|null;delivery_interval?:number|null;ctr?:number|null;campaign_id?:string;image_png?:string|null;id:string;placement:string;kind:string;title:string;description:string;target_url:string;sort_order:number;ends_at:string|null};
export type Campaign={chinese_copy_blocked?:boolean;delivery_daily_impressions?:number|null;chinese_copy?:{title:string;description:string}|null;delivery_pin?:string|null;delivery_interval?:number|null;image_png?:string|null;has_media?:boolean;id:string;title:string;description:string;target_url:string;languages:Language[];mode:string;placement:string;status:string;created_at:string;wallet_raw?:string;external_verdict?:string|null};
export type AdStat={campaign_id:string;day:string;language:string;device:string;impressions:string;valid_clicks:string;invalid_clicks:string;spend_nano:string};
export type MediaRateKey="image_desktop_nano"|"image_mobile_nano"|"image_fixed_nano"|"gif_desktop_nano"|"gif_mobile_nano"|"gif_fixed_nano";
export const mediaRateKeys:MediaRateKey[]=["image_desktop_nano","image_mobile_nano","image_fixed_nano","gif_desktop_nano","gif_mobile_nano","gif_fixed_nano"];
export type BillingRates={enabled:boolean;desktop_nano:string;mobile_nano:string;fixed_nano:string}&Partial<Record<MediaRateKey,string>>;
export type CpcSettings={guestEnabled?:boolean;rates:BillingRates;campaigns:{id:string;anonymous_cpc_enabled?:boolean;cpc_enabled:boolean;daily_budget_nano:string;total_budget_nano:string;desktop_cap_nano:string;mobile_cap_nano:string;spent_nano:string;desktop_nano?:string;mobile_nano?:string}[]};
export type FixedBooking={stopped_at?:string|null;compensation_state?:string|null;credited_nano?:string|null;decision_reason?:string|null;id:string;campaign_id:string;placement:string;languages:Language[];starts_at:string;ends_at:string;amount_nano:string};
export type FixedAds={enabled:boolean;daily_nano:string;campaign_rates?:Record<string,string>;bookings:FixedBooking[]};
export type AdAppeal={id:string;campaign_id:string;version:number;reason:string;state:string;created_at:string;decision_reason:string|null};
export type AccountPenalty={id:string;reason:string;created_at:string;expires_at:string|null;ended_at?:string|null;end_reason?:string|null;appeal_state?:string|null;decision_reason?:string|null};
export type AccountPenaltySnapshot={active:AccountPenalty|null;history:AccountPenalty[]};
export type AccountPenaltyAppeal={id:string;penalty_id:string;wallet_raw:string;reason:string;state:string;created_at:string;decision_reason:string|null;penalty_reason:string;expires_at:string|null};
export type Account={penalty?:AccountPenaltySnapshot;appeals?:AdAppeal[];paid_nano:string;gift_nano:string;coupon_nano:string;frozen:boolean;campaigns:Campaign[];stats:AdStat[];ledger:{id:string;kind:string;amount_nano:string;created_at:string}[]};
export async function adsCall<T>(body:Record<string,unknown>,admin=false):Promise<T>{
 const call=()=> (admin?supabase:anonymousSupabase).functions.invoke("v4-ads",{body});
 // Only SELECT-backed admin reads may retry after transport failure. No write retries.
 const read=admin&&["admin-list","admin-curated-list","admin-moderation-list","admin-appeals"].includes(String(body.action));
 const {data,error}=await (read?retryAdminRead(call):call());
 if(error||!data||data.success!==true){
  const ctx=(error as {context?:unknown}|null)?.context;
  if(ctx instanceof Response){
   let reason="";try{const body=await ctx.clone().json();if(typeof body?.error==="string")reason=body.error}catch{/* no response body */}
   if(reason==="Admin MFA required")throw Error("管理员需要先完成双因素验证。");
   if(reason==="Admin required")throw Error("当前会话没有管理员权限。");
   if(reason==="Image upload not released")throw Error("素材上传尚未开放，请联系管理员。");
   if(reason==="Official media not enrolled")throw Error("素材未登记或文件与 VPS 筛查输出不一致。");
   if(reason==="Official link review not cleared")throw Error("推广链接未通过 Web Risk 核查。");
   if(reason==="Media safety review not cleared")throw Error("素材尚未通过安全筛查，未保存。");
   if(reason==="Fresh TON Proof required")throw Error("钱包验证已过期，请重新验证钱包。");
   throw Error("Ads 请求未确认（HTTP "+ctx.status+"）。请先刷新核对状态。");
  }
  throw Error(admin?"广告接口暂不可达，数据或操作结果尚未确认。请先刷新读取状态。":"Ads unavailable or request rejected. Verify session and retry read-only.");
 }
 return data as T;
}
export function ton(n:string){const v=BigInt(n);return (v/1000000000n).toString()+"."+(v%1000000000n).toString().padStart(9,"0").replace(/0+$/,"").padEnd(2,"0");}
export function nano(v:string){if(!/^(?:0|[1-9]\d{0,6})(?:\.\d{1,9})?$/.test(v))throw Error("Invalid TON amount");const [a,b=""]=v.split(".");const n=BigInt(a)*1000000000n+BigInt(b.padEnd(9,"0"));if(n<1n||n>1000000000000000n)throw Error("Invalid TON amount");return String(n);}
export function saveCsv(name:string,rows:string[][]){const csv=rows.map(row=>row.map(value=>{const v=/^[=+\-@\t\r]/.test(value)?"'"+value:value;return '"'+v.replaceAll('"','""')+'"'}).join(",")).join("\r\n");const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

// Ads guest sessions are cookie-only, independent of wallet/Telegram/Supabase Auth.
let guestSessionFlight:Promise<void>|null=null,guestSessionUntil=0;
async function guestRequest<T>(body:Record<string,unknown>):Promise<T>{
 const response=await fetch("/api/ads-guest",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
 let data;try{data=await response.json()}catch{throw Error("guest_proxy_invalid_response")}
 if(!response.ok||data?.success!==true){
  const code=typeof data?.error==="string"&&/^guest_[a-z_]{1,60}$/.test(data.error)?data.error:"guest_request_unconfirmed";
  if(code==="guest_session_required"||code==="guest_signature_rejected")guestSessionUntil=0;
  throw Error(code);
 }
 return data as T;
}
function ensureAdsGuestSession(){
 if(guestSessionUntil>Date.now())return Promise.resolve();
 if(!guestSessionFlight)guestSessionFlight=guestRequest<{success:true}>({action:"guest-session"}).then(()=>{guestSessionUntil=Date.now()+60000}).finally(()=>{guestSessionFlight=null});
 return guestSessionFlight;
}
export async function guestAdsCall<T>(body:Record<string,unknown>):Promise<T>{
 if(body.action==="guest-view-start")await ensureAdsGuestSession();
 return guestRequest<T>(body);
}
