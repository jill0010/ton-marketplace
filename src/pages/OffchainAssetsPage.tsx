import {rememberCopy,renderStoredCopy} from "../lib/public-business-copy";
import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {call,failureCode,readExistingTelegramIdentity,telegramIdentityChanged,type Identity,type OffchainChannelCheck,type OffchainAsset} from "../lib/telegram-login";
import {useLanguage} from "../lib/useLanguage";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";

export function OffchainAssetsPage(){
 const {t}=useLanguage();
 const wallet=useVerifiedTonWallet();
 const [assets,setAssets]=useState<OffchainAsset[]>([]),[prices,setPrices]=useState<Record<string,string>>({}),[notice,setNotice]=useState("");
 const [identity,setIdentity]=useState<Identity|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
 const [input,setInput]=useState(""),[results,setResults]=useState<OffchainChannelCheck[]>([]),[bot,setBot]=useState(""),[error,setError]=useState("");
 const generation=useRef(0);
 useEffect(()=>{
  let active=true;
  const refresh=()=>{
   const request=++generation.current;
   setLoading(true);setBusy(false);setResults([]);setAssets([]);setPrices({});setNotice("");setBot("");setError("");
   void readExistingTelegramIdentity().then(async value=>{if(!active||request!==generation.current)return;setIdentity(value);if(value){try{const r=await call({action:"my-offchain-channels"},true);if(active&&request===generation.current)setAssets(r.assets??[])}catch{/* pilot may be disabled */}}}).catch(()=>{if(active&&request===generation.current)setIdentity(null)}).finally(()=>{if(active&&request===generation.current)setLoading(false)});
  };
  refresh();window.addEventListener(telegramIdentityChanged,refresh);
  return()=>{active=false;++generation.current;window.removeEventListener(telegramIdentityChanged,refresh)};
 },[]);
 async function verify(action="verify-offchain-channels"){
  if(!identity||busy||!input.trim())return;
  const request=++generation.current;
  setBusy(true);setError("");setNotice("");
  try{
   const r=await call({action,channels:input,prices,wallet:wallet.walletVerification?.address},true);
   if(request!==generation.current)return;
   if(!r.available||!Array.isArray(r.channels))throw Error("Unavailable");
   setResults(r.channels);setBot(r.bot_username??"");if(r.assets)setAssets(r.assets);if(r.saved)setNotice(action==="list-offchain-channels"?rememberCopy("Pilot listings saved. Checkout is disabled.","受控上架已保存，购买功能仍关闭。"):rememberCopy("Channel assets saved.","频道资产已保存。"));else if(r.saved===false)setNotice(rememberCopy("No changes saved: verify every channel first.","未保存：请先完成全部频道确权。"));
  }catch(e){if(request===generation.current)setError(failureCode(e))}
  finally{if(request===generation.current)setBusy(false)}
 }
 async function delist(chat_id:string){
  if(busy||!identity)return;
  const request=++generation.current;setBusy(true);setError("");setNotice("");
  try{const r=await call({action:"delist-offchain-channel",chat_id},true);if(request===generation.current&&r.assets)setAssets(r.assets)}catch(e){if(request===generation.current)setError(failureCode(e))}finally{if(request===generation.current)setBusy(false)}
 }
 function formatNano(s:string|null){if(!s||!/^\d+$/.test(s))return "—";const n=s.padStart(10,"0");return n.slice(0,-9)+"."+n.slice(-9).replace(/0+$/,"").padEnd(1,"0")}
 const labels:Record<OffchainChannelCheck["status"],string>={verified:t("Ownership verified","所有权已核验"),bot_required:t("Add business bot as administrator","请添加业务 Bot 为管理员"),not_owner:t("Logged-in account is not the owner","当前登录账号不是频道所有者"),unavailable:t("Could not verify channel","暂无法核验频道")};
 const errors:Record<string,string>={OFFCHAIN_RETRY_LATER:t("Please retry after 15 seconds.","请在 15 秒后重试。"),OFFCHAIN_STORAGE_UNAVAILABLE:t("Asset storage is not installed yet.","频道资产数据库尚未安装。"),OFFCHAIN_LISTING_NOT_RELEASED:t("Pilot listings are not enabled.","受控上架暂未开放。"),OFFCHAIN_INVALID_PRICE:t("Enter a positive GRAM price for each channel (up to 9 decimals).","请为每个频道输入有效 GRAM 价格，最多九位小数。"),OFFCHAIN_WALLET_REQUIRED:t("Verify your TON wallet first.","请先验证 TON 钱包。"),OFFCHAIN_SAVE_FAILED:t("Save rejected. Check your wallet, asset limit or channel ownership.","保存被拒绝，请核对钱包、资产数量或频道归属。"),OFFCHAIN_NOT_RELEASED:t("Channel verification is not open yet.","频道确权暂未开放。"),OFFCHAIN_PILOT_ONLY:t("Channel verification is limited to the pilot.","频道确权目前仅限受控测试。"),OFFCHAIN_INVALID_CHANNELS:t("Enter up to 10 public channel usernames or t.me links.","请输入最多 10 个公开频道用户名或 t.me 链接。"),TELEGRAM_LOGIN_REQUIRED:t("Please connect Telegram again.","请重新连接 Telegram。"),TELEGRAM_LOGIN_CHANGED:t("Telegram login changed. Retry.","Telegram 登录身份已变化，请重试。"),OFFCHAIN_BOT_NOT_CONFIGURED:t("Business bot is not available yet.","业务 Bot 暂不可用。")};
 return <section className="mx-auto max-w-4xl space-y-5 rounded-2xl border border-white/10 p-6">
  <h1 className="text-2xl font-semibold">{t("Off-chain Assets","未上链资产")}</h1>
  <p className="text-sm text-zinc-400">{t("Public Telegram channels only. Pilot listings do not accept payments or transfer ownership.","仅支持 Telegram 公开频道。受控上架不收款、不转移所有权。")}</p>
  {loading?<p role="status">{t("Checking Telegram login…","正在核验 Telegram 登录…")}</p>:!identity?<p>{t("Connect Telegram using the button at the top of the page.","请使用网页顶部按钮连接 Telegram。")}</p>:<>
   <p className="text-sm">{t("Telegram account","Telegram 账号")}: {identity.display_name??(identity.username?"@"+identity.username:identity.telegram_id)}</p>
   <label className="block space-y-2"><span>{t("Public channel usernames","公开频道用户名")}</span><textarea value={input} onChange={e=>{setInput(e.target.value);setResults([]);setPrices({});setError("");setNotice("")}} disabled={busy} maxLength={2048} rows={5} placeholder={"@example_channel\nhttps://t.me/example_channel2"} className="w-full rounded-lg border border-white/10 bg-black/20 p-3"/></label>
   <p className="text-sm text-zinc-400">{t("One channel per line, up to 10. Add the marketplace business bot as an administrator with the minimum permissions needed.","每行一个频道，最多 10 个。请将商城业务 Bot 设置为管理员，仅授予必要权限。")}</p>
   <button type="button" disabled={busy||!input.trim()} onClick={()=>void verify()} className="rounded-lg bg-sky-600 px-4 py-2 text-white disabled:opacity-50">{busy?t("Verifying…","正在确权…"):t("Verify ownership","核验所有权")}</button>
   {bot&&<p className="text-sm">{t("Business bot","业务 Bot")}: <a className="text-sky-300" href={"https://t.me/"+bot} target="_blank" rel="noreferrer">@{bot}</a></p>}
   {error&&<p role="alert" className="text-amber-200">{errors[error]??t("Verification unavailable. Retry later.","暂无法核验，请稍后重试。")}</p>}
   {notice&&<p role="status" className="text-green-300">{renderStoredCopy(notice,t)}</p>}
   {results.length>0&&<div className="space-y-2">{results.map(r=><div key={r.username} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3"><div><strong>@{r.username}</strong>{r.title&&<p className="text-sm text-zinc-400">{r.title}</p>}</div><span className={r.status==="verified"?"text-green-300":"text-amber-200"}>{labels[r.status]}</span>{r.status==="verified"&&<label className="text-sm">{t("Price (TON)","价格（TON）")}<input className="ml-2 w-28 rounded border border-white/10 bg-black/20 p-2" inputMode="decimal" value={prices[r.username]??""} onChange={e=>setPrices(p=>({...p,[r.username]:e.target.value}))} disabled={busy}/></label>}</div>)}</div>}
   {results.length>0&&results.every(r=>r.status==="verified")&&<div className="flex flex-wrap gap-2"><button disabled={busy} className="rounded border border-white/20 px-4 py-2 disabled:opacity-50" onClick={()=>void verify("save-offchain-channels")}>{t("Save drafts","保存草稿")}</button>{!wallet.isWalletVerified?<button disabled={wallet.connecting||wallet.verifying} className="rounded bg-sky-600 px-4 py-2" onClick={()=>void wallet.connectAndVerifyWallet()}>{t("Verify TON wallet","验证 TON 钱包")}</button>:<button disabled={busy||results.some(r=>!prices[r.username]?.trim())} className="rounded bg-sky-600 px-4 py-2 disabled:opacity-50" onClick={()=>void verify("list-offchain-channels")}>{t("List channels (pilot)","批量上架（受控）")}</button>}</div>}
   <h2 className="text-xl font-semibold">{t("My channels","我的频道")}</h2>
   {assets.length===0?<p className="text-zinc-400">{t("No saved channels","暂无已保存频道")}</p>:assets.map(a=><div key={a.chat_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-3"><div><strong>@{a.username}</strong><p className="text-sm text-zinc-400">{a.title} · {formatNano(a.price_nano)} GRAM</p></div><span>{({draft:t("Draft","草稿"),listed:t("Listed (pilot)","已上架（受控）"),delisted:t("Delisted","已下架"),suspended:t("Verification unavailable","核验异常，已暂停")})[a.state]}</span>{(a.state==="listed"||a.state==="suspended")&&<button disabled={busy} className="rounded border border-white/20 px-3 py-2" onClick={()=>void delist(a.chat_id)}>{t("Delist","下架")}</button>}</div>)}
  </>}
  <Link className="mr-4 inline-block text-sky-300" to="/channels">{t("Channel marketplace","频道市场")}</Link><Link className="mr-4 inline-block text-sky-300" to="/channels/orders">{t("My channel orders","我的频道订单")}</Link>
  <Link className="inline-block text-sky-300" to="/">{t("Back to marketplace","返回商城")}</Link>
 </section>
}
