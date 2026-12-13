import {supabase} from "./supabase";
const key="freegment-ops-telegram-state";
export async function opsTelegramCall(body:Record<string,unknown>){
 const {data:{session}}=await supabase.auth.getSession();
 if(!session||session.user.is_anonymous!==false)throw Error("请重新登录正式管理员账户");
 const {data,error}=await supabase.functions.invoke("v4-ops-telegram-login",{body,headers:{Authorization:"Bearer "+session.access_token}});
 if(error||data?.success!==true){let code="";const ctx=(error as {context?:unknown}|null)?.context;if(ctx instanceof Response)try{code=(await ctx.clone().json())?.code??""}catch{}
  const messages:Record<string,string>={ADMIN_SESSION_REQUIRED:"管理会话失效，请重新验证钱包",ADMIN_SESSION_CHANGED:"管理会话已改变，请重新验证钱包",ADMIN_TELEGRAM_NOT_READY:"员工尚未获 Telegram ID 授权，或请求过于频繁",TELEGRAM_ID_NOT_AUTHORIZED:"Telegram ID 与授权不匹配；根管理员首次请使用 @svipi",CHALLENGE_EXPIRED_OR_USED:"授权已过期或使用，请重新开始"};
  throw Error(messages[code]??"管理员 Telegram 验证未完成，请重试。");
 }
 return data;
}
export async function startOpsTelegram(){
 const r=await opsTelegramCall({action:"start"}),u=new URL(r.url);
 const state=u.searchParams.get("state")??"";
 if(u.origin!=="https://oauth.telegram.org"||u.pathname!=="/auth"||!/^[A-Za-z0-9_-]{43}$/.test(state))throw Error("无效授权地址");
 sessionStorage.setItem(key,JSON.stringify({state,expires:Date.now()+300000}));
 window.location.assign(u.href);
}
export function hasOpsTelegramMarker(){try{return !!sessionStorage.getItem(key)}catch{return false}}
export async function finishOpsTelegram(params:URLSearchParams){
 const value=sessionStorage.getItem(key);sessionStorage.removeItem(key);
 const marker=JSON.parse(value??"null");
 if(!marker||marker.expires<Date.now()||params.has("error")||params.get("state")!==marker.state||!params.get("code"))throw Error("管理员 Telegram 授权取消、过期或不匹配。");
 await opsTelegramCall({action:"finish",state:marker.state,code:params.get("code")});
}
