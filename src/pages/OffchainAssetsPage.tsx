import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {call,failureCode,readExistingTelegramIdentity,telegramIdentityChanged,type Identity,type OffchainChannelCheck} from "../lib/telegram-login";
import {useLanguage} from "../lib/useLanguage";

export function OffchainAssetsPage(){
 const {t}=useLanguage();
 const [identity,setIdentity]=useState<Identity|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [input,setInput]=useState(""),[results,setResults]=useState<OffchainChannelCheck[]>([]),[bot,setBot]=useState(""),[error,setError]=useState("");
 const generation=useRef(0);
 useEffect(()=>{
  let active=true;
  const refresh=()=>{
   const request=++generation.current;
   setLoading(true);setBusy(false);setResults([]);setBot("");setError("");
   void readExistingTelegramIdentity().then(value=>{if(active&&request===generation.current)setIdentity(value)}).catch(()=>{if(active&&request===generation.current)setIdentity(null)}).finally(()=>{if(active&&request===generation.current)setLoading(false)});
  };
  refresh();window.addEventListener(telegramIdentityChanged,refresh);
  return()=>{active=false;++generation.current;window.removeEventListener(telegramIdentityChanged,refresh)};
 },[]);
 async function verify(){
  if(!identity||busy||!input.trim())return;
  const request=++generation.current;
  setBusy(true);setResults([]);setError("");
  try{
   const r=await call({action:"verify-offchain-channels",channels:input},true);
   if(request!==generation.current)return;
   if(!r.available||!Array.isArray(r.channels))throw Error("Unavailable");
   setResults(r.channels);setBot(r.bot_username??"");
  }catch(e){if(request===generation.current)setError(failureCode(e))}
  finally{if(request===generation.current)setBusy(false)}
 }
 const labels:Record<OffchainChannelCheck["status"],string>={verified:t("Ownership verified","所有权已核验"),bot_required:t("Add business bot as administrator","请添加业务 Bot 为管理员"),not_owner:t("Logged-in account is not the owner","当前登录账号不是频道所有者"),unavailable:t("Could not verify channel","暂无法核验频道")};
 const errors:Record<string,string>={OFFCHAIN_NOT_RELEASED:t("Channel verification is not open yet.","频道确权暂未开放。"),OFFCHAIN_PILOT_ONLY:t("Channel verification is limited to the pilot.","频道确权目前仅限受控测试。"),OFFCHAIN_INVALID_CHANNELS:t("Enter up to 10 public channel usernames or t.me links.","请输入最多 10 个公开频道用户名或 t.me 链接。"),TELEGRAM_LOGIN_REQUIRED:t("Please connect Telegram again.","请重新连接 Telegram。"),TELEGRAM_LOGIN_CHANGED:t("Telegram login changed. Retry.","Telegram 登录身份已变化，请重试。"),OFFCHAIN_BOT_NOT_CONFIGURED:t("Business bot is not available yet.","业务 Bot 暂不可用。")};
 return <section className="mx-auto max-w-4xl space-y-5 rounded-2xl border border-white/10 p-6">
  <h1 className="text-2xl font-semibold">{t("Off-chain Assets","未上链资产")}</h1>
  <p className="text-sm text-zinc-400">{t("Public Telegram channels only. This pilot checks ownership; it does not save listings, request payment or transfer ownership.","仅支持 Telegram 公开频道。本次测试只核验所有权，不保存上架记录、不收款、不转移所有权。")}</p>
  {loading?<p role="status">{t("Checking Telegram login…","正在核验 Telegram 登录…")}</p>:!identity?<p>{t("Connect Telegram using the button at the top of the page.","请使用网页顶部按钮连接 Telegram。")}</p>:<>
   <p className="text-sm">{t("Telegram account","Telegram 账号")}: {identity.display_name??(identity.username?"@"+identity.username:identity.telegram_id)}</p>
   <label className="block space-y-2"><span>{t("Public channel usernames","公开频道用户名")}</span><textarea value={input} onChange={e=>{setInput(e.target.value);setResults([]);setError("")}} disabled={busy} maxLength={2048} rows={5} placeholder={"@example_channel\nhttps://t.me/example_channel2"} className="w-full rounded-lg border border-white/10 bg-black/20 p-3"/></label>
   <p className="text-sm text-zinc-400">{t("One channel per line, up to 10. Add the marketplace business bot as an administrator with the minimum permissions needed.","每行一个频道，最多 10 个。请将商城业务 Bot 设置为管理员，仅授予必要权限。")}</p>
   <button type="button" disabled={busy||!input.trim()} onClick={()=>void verify()} className="rounded-lg bg-sky-600 px-4 py-2 text-white disabled:opacity-50">{busy?t("Verifying…","正在确权…"):t("Verify ownership","核验所有权")}</button>
   {bot&&<p className="text-sm">{t("Business bot","业务 Bot")}: <a className="text-sky-300" href={"https://t.me/"+bot} target="_blank" rel="noreferrer">@{bot}</a></p>}
   {error&&<p role="alert" className="text-amber-200">{errors[error]??t("Verification unavailable. Retry later.","暂无法核验，请稍后重试。")}</p>}
   {results.length>0&&<div className="space-y-2">{results.map(r=><div key={r.username} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3"><div><strong>@{r.username}</strong>{r.title&&<p className="text-sm text-zinc-400">{r.title}</p>}</div><span className={r.status==="verified"?"text-green-300":"text-amber-200"}>{labels[r.status]}</span></div>)}</div>}
  </>}
  <Link className="inline-block text-sky-300" to="/">{t("Back to marketplace","返回商城")}</Link>
 </section>
}
