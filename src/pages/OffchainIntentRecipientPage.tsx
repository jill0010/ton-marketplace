import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useLanguage} from "../lib/useLanguage";
import {anonymousSupabase} from "../lib/supabase";
import {r5SessionBinding,sameR5SessionBinding} from "../lib/offchain-device-session";
import {callBound,readExistingTelegramIdentity,telegramIdentityChanged,type RecipientIntentPreview} from "../lib/telegram-login";
export function OffchainIntentRecipientPage(){
 const {t}=useLanguage();
 const [code,setCode]=useState(""),[preview,setPreview]=useState<RecipientIntentPreview|null>(null),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[error,setError]=useState(false);
 const seq=useRef(0),flight=useRef(false),previewScope=useRef<string|null>(null);
 useEffect(()=>{
  const clear=()=>{++seq.current;flight.current=false;previewScope.current=null;setCode("");setPreview(null);setBusy(false);setDone(false);setError(false)};
  window.addEventListener(telegramIdentityChanged,clear);
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"||event==="SIGNED_IN"||event==="USER_UPDATED")clear()});
  return()=>{++seq.current;previewScope.current=null;subscription.unsubscribe();window.removeEventListener(telegramIdentityChanged,clear)};
 },[]);
 async function run(confirm:boolean){
  if(flight.current||done||!/^[0-9a-f]{64}$/.test(code)||(confirm&&(!preview||!(Date.parse(preview.expires_at)>Date.now()))))return;
  const n=++seq.current;flight.current=true;setBusy(true);setError(false);
  try{
   const before=(await anonymousSupabase.auth.getSession()).data.session;
   const identity=await readExistingTelegramIdentity();
   const checked=(await anonymousSupabase.auth.getSession()).data.session;
   const scope=r5SessionBinding(before,identity);
   if(n!==seq.current)return;
   if(!scope||!sameR5SessionBinding(before,identity,checked,identity)||(confirm&&previewScope.current!==scope))throw Error("Identity changed");
   const r=await callBound({action:confirm?"confirm-offchain-intent-recipient":"preview-offchain-intent-recipient",recipient_code:code,...(confirm?{accept:true}:{})},before,()=>n===seq.current&&(!confirm||!!preview&&Date.parse(preview.expires_at)>Date.now()));
   const current=await readExistingTelegramIdentity();
   const after=(await anonymousSupabase.auth.getSession()).data.session;
   if(n!==seq.current)return;
   if(!sameR5SessionBinding(before,identity,after,current))throw Error("Identity changed");
   if(r.payment_enabled!==false||r.may_broadcast!==false)throw Error("Unexpected payable response");
   if(confirm){if(r.confirmed!==true)throw Error("Confirmation unavailable");previewScope.current=null;setCode("");setPreview(null);setDone(true)}
   else {const p=r.recipient_preview;if(!p||p.payment_enabled!==false||p.may_broadcast!==false||!(Date.parse(p.expires_at)>Date.now()))throw Error("Preview unavailable");previewScope.current=scope;setPreview(p)}
  }catch{if(n===seq.current){previewScope.current=null;setError(true);setPreview(null)}}
  finally{if(n===seq.current){flight.current=false;setBusy(false)}}
 }
 return <section className="mx-auto max-w-lg space-y-4"><h1 className="text-xl font-bold">{t("Confirm recipient code","确认接收码")}</h1><p className="text-sm text-zinc-400">{t("Sign in with Telegram in the header first.","请先通过顶部按钮登录 Telegram。")}</p><p className="text-xs text-amber-200">{t("Payment and delivery are disabled. Do not transfer funds or ownership.","付款和交付暂未开放，请勿转账或转移所有权。")}</p>
 {!done&&<><label className="block text-sm" htmlFor="recipient-code">{t("Recipient confirmation code","接收确认码")}</label><input id="recipient-code" type="password" autoComplete="off" spellCheck={false} dir="ltr" className="w-full rounded-lg border border-white/20 bg-black/20 p-3" value={code} maxLength={64} disabled={busy} onChange={e=>{previewScope.current=null;setCode(e.target.value.trim().toLowerCase());setPreview(null);setError(false)}}/><button disabled={busy||!/^[0-9a-f]{64}$/.test(code)} className="w-full rounded-lg bg-sky-600 p-3 disabled:opacity-50" onClick={()=>void run(false)}>{t("Review recipient details","查看接收资料")}</button></>}
 {preview&&<div className="space-y-3 rounded-lg border border-white/10 p-3"><p dir="ltr">@{preview.username}</p><p>{t("Recipient","接收者")}: <span dir="ltr">@{preview.recipient_username}</span></p><p>{t("Expires","到期")}: {new Date(preview.expires_at).toLocaleString()}</p><button disabled={busy} className="w-full rounded-lg bg-sky-600 p-3 disabled:opacity-50" onClick={()=>void run(true)}>{t("Confirm recipient identity","确认接收身份")}</button></div>}
 {done&&<p role="status" className="text-emerald-300">{t("Recipient confirmed. Ask the buyer to refresh their preview.","接收者已确认，请通知买家刷新购买预览。")}</p>}
 {error&&<p role="alert" className="text-amber-200">{t("Purchase preview unavailable. Verify your account and retry.","购买准备暂不可用，请核验账号后重试。")}</p>}
 <Link to="/?category=offchain" className="block text-sky-300">{t("Back to channel market","返回频道市场")}</Link></section>
}
