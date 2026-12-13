import {useEffect,useRef,useState} from "react";
import {useLocation} from "react-router-dom";
import {anonymousSupabase} from "../lib/supabase";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
import {useLanguage} from "../lib/useLanguage";
import {readExistingTelegramIdentity,telegramIdentityChanged} from "../lib/telegram-login";

type Referral={code:string;website:string;bot:string;captured_invites:number;reward_execution_enabled:false};
const btn="rounded-lg border border-white/15 px-4 py-2 text-sm disabled:opacity-40";
export function InvitePage(){
 const {t}=useLanguage(),{search}=useLocation(),w=useVerifiedTonWallet();
 const code=new URLSearchParams(search).get("ref")??"";
 const valid=/^[a-f0-9]{32}$/.test(code);
 const [telegram,setTelegram]=useState(false),[result,setResult]=useState<Referral|null>(null),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const generation=useRef(0),locked=useRef(false);
 useEffect(()=>{
  let alive=true;const refresh=()=>{const g=++generation.current;setResult(null);setTelegram(false);void readExistingTelegramIdentity().then(v=>{if(alive&&g===generation.current)setTelegram(!!v)}).catch(()=>{})};
  refresh();window.addEventListener(telegramIdentityChanged,refresh);
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange((e)=>{if(e==="SIGNED_IN"||e==="SIGNED_OUT")window.setTimeout(()=>{if(alive)refresh()},0)});
  return()=>{alive=false;++generation.current;subscription.unsubscribe();window.removeEventListener(telegramIdentityChanged,refresh)};
 },[w.walletAddress,w.isWalletVerified,search]);
 async function act(capture:boolean){
  if(locked.current||!w.isWalletVerified||!telegram)return;
  if(capture&&(!valid||!window.confirm(t("Confirm your first referral attribution? This does not grant rewards.","确认首次邀请归因？此操作不会发放奖励。"))))return;
  locked.current=true;setBusy(true);setNotice("");const g=generation.current;
  try{
   const {data,error}=capture?await anonymousSupabase.rpc("v4_growth_capture_referral",{p_code:code}):await anonymousSupabase.rpc("v4_growth_my_referral");
   if(error)throw Error(error.message);
   if(g!==generation.current)return;
   if(capture)setNotice(data===true?t("Referral recorded. Reward eligibility is not confirmed.","邀请归因已记录，尚未确认奖励资格。"):t("Referral not recorded: invalid, self-referral or already attributed.","未记录：无效、自邀或已有归因。"));
   else if(data&&/^[a-f0-9]{32}$/.test(data.code)&&data.website==="https://freegment.com/?ref="+data.code&&data.bot==="https://t.me/FgmtBot?start=ref_"+data.code)setResult(data as Referral);
   else throw Error("INVALID_REFERRAL_RESPONSE");
  }catch{if(g===generation.current)setNotice(t("Referral service unavailable or identity verification required.","推广服务暂不可用，或需重新验证身份。"))}finally{locked.current=false;setBusy(false)}
 }
 async function copy(value:string){try{await navigator.clipboard.writeText(value);setNotice(t("Copied.","已复制。"))}catch{setNotice(t("Copy manually.","请手动复制。"))}}
 return <section className="mx-auto max-w-3xl space-y-4">
  <h1 className="text-2xl font-semibold">{t("Invite & Earn","邀请推广")}</h1>
  <p className="text-zinc-400 text-sm">{t("Referral registration only. Rewards are not yet enabled.","当前仅支持邀请归因登记，尚未开放奖励发放。")}</p>
  <div className="rounded-xl border border-white/10 p-4 space-y-3">
   <p>{t("Verify your TON wallet and Telegram account using the header controls.","请使用页顶按钮完成 TON 钱包与 Telegram 身份验证。")}</p>
   <p>{t("Wallet verification","钱包验证")}：{w.isWalletVerified?t("Verified","已验证"):t("Required","待验证")} · Telegram：{telegram?t("Verified","已验证"):t("Required","待验证")}</p>
   {code&&<div className="space-y-2"><p>{valid?t("Invitation detected. Confirm after identity verification.","已检测到邀请，请验证身份后确认。"):t("Invalid referral code.","无效推广码。")}</p><button className={btn} disabled={!valid||busy||!telegram||!w.isWalletVerified} onClick={()=>void act(true)}>{t("Confirm invitation","确认邀请")}</button></div>}
   <button className={btn} disabled={busy||!telegram||!w.isWalletVerified} onClick={()=>void act(false)}>{t("Get my referral links","获取我的推广链接")}</button>
   {result&&w.isWalletVerified&&telegram&&<div className="space-y-2 border-t border-white/10 pt-3"><p>{t("Recorded referrals","已记录归因")}：{result.captured_invites}</p>{[result.website,result.bot].map(url=><div key={url} className="space-y-1"><p className="break-all text-sky-300">{url}</p><button className={btn} onClick={()=>void copy(url)}>{t("Copy link","复制链接")}</button></div>)}</div>}
   {notice&&<p role="status">{notice}</p>}
  </div>
 </section>
}
