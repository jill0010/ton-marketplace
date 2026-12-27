import {useLayoutEffect,useRef,useState} from "react";
import {callTelegramPage,failureCode,type LinkedWalletAssets,type LinkedTelegramAccount} from "../lib/telegram-login";
import {nanoPriceInput} from "../lib/offchain-asset-selection";
import {useLanguage} from "../lib/useLanguage";

export function LinkedTelegramAssets({wallet,telegramId,version,scopeKey,isScopeCurrent}:{wallet:string;telegramId:string;version:number;scopeKey:string;isScopeCurrent:(key:string)=>boolean}){
 const {t}=useLanguage();
 const [snapshot,setSnapshot]=useState<LinkedWalletAssets|null>(null),[status,setStatus]=useState<"loading"|"ready"|"disabled"|"error">("loading"),[error,setError]=useState(""),[filter,setFilter]=useState("all"),[busy,setBusy]=useState(false),[refresh,setRefresh]=useState(0);
 const generation=useRef(0),lock=useRef(false);
 const valid=(s:LinkedWalletAssets|undefined):s is LinkedWalletAssets=>!!s&&s.wallet===wallet&&s.current_telegram_id===telegramId&&Array.isArray(s.accounts)&&Array.isArray(s.assets);
 useLayoutEffect(()=>{
  const request=++generation.current;lock.current=false;setBusy(false);setStatus("loading");setSnapshot(null);setError("");setFilter("all");
  const live=()=>request===generation.current&&isScopeCurrent(scopeKey);
  void callTelegramPage({action:"my-offchain-wallet-assets",wallet,telegram_id:telegramId},scopeKey,live).then(({value:r})=>{
   if(!live())return;
   if(!r.available){setStatus("disabled");return;}
   if(!valid(r.wallet_assets))throw Error("Mismatched snapshot");
   setSnapshot(r.wallet_assets);setStatus("ready");
  }).catch(e=>{if(live()){setStatus("error");setError(failureCode(e));}});
  return()=>{++generation.current};
 },[wallet,telegramId,version,refresh,scopeKey,isScopeCurrent]);
 async function link(){
  if(lock.current||busy||status!=="ready"||!isScopeCurrent(scopeKey))return;lock.current=true;setBusy(true);setError("");
  const request=++generation.current,live=()=>request===generation.current&&isScopeCurrent(scopeKey);
  try{
   const {value:r}=await callTelegramPage({action:"link-offchain-account",wallet,telegram_id:telegramId},scopeKey,live);
   if(!live())return;
   if(!r.available||!valid(r.wallet_assets))throw Error("Mismatched snapshot");
   setSnapshot(r.wallet_assets);setFilter("all");
  }catch(e){if(live()){setSnapshot(null);setStatus("error");setError(failureCode(e))}}
  finally{if(request===generation.current){lock.current=false;setBusy(false)}}
 }
 if(status==="disabled")return null;
 const label=(a:LinkedTelegramAccount)=>a.username?"@"+a.username:a.display_name?.trim()||a.telegram_id;
 const linked=snapshot?.accounts.some(a=>a.telegram_id===telegramId);
 const names=new Map(snapshot?.accounts.map(a=>[a.telegram_id,label(a)])??[]);
 const assets=snapshot?.assets.filter(a=>filter==="all"||a.telegram_id===filter)??[];
 const stateLabels={draft:t("Draft","草稿"),listed:t("Listed (pilot)","已上架（受控）"),delisted:t("Delisted","已下架"),suspended:t("Suspended","已暂停")};
 return <section className="space-y-3 rounded-xl border border-white/10 p-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">{t("Linked Telegram accounts","已关联 Telegram 账号")}</h2><button type="button" disabled={busy||status==="loading"} className="rounded border px-3 py-2 disabled:opacity-50" onClick={()=>setRefresh(x=>x+1)}>{t("Refresh","刷新")}</button></div>
  {status==="loading"?<p role="status">{t("Loading…","加载中…")}</p>:<>
   {error&&<p role="alert" className="text-amber-200">{error==="OFFCHAIN_ACCOUNT_ALREADY_LINKED"?t("This Telegram account is already linked to another wallet.","此 Telegram 账号已关联其他钱包。"):t("Unable to confirm account linking or load linked assets. Refresh to retry.","暂无法确认账号关联或读取关联资产，请刷新重试。")}</p>}
   {snapshot&&<>
    <p className="text-sm text-zinc-400">{t("Link another account by logging out of Telegram and connecting it again. Keep your wallet connected.","退出 Telegram 登录后连接另一个账号即可继续关联，保持钱包连接。")}</p>
    {linked?<p className="text-sm text-green-300">{t("Current account linked","当前账号已关联")}</p>:<button type="button" disabled={busy} onClick={()=>void link()} className="rounded bg-sky-600 px-3 py-2 disabled:opacity-50">{t("Link current Telegram account","关联当前 Telegram 账号")}</button>}
    {snapshot.accounts.length?<div className="flex flex-wrap gap-2">{snapshot.accounts.map(a=><span key={a.telegram_id} className="rounded border border-white/10 px-2 py-1 text-sm"><bdi>{label(a)}</bdi>{a.telegram_id===telegramId&&" ✓"}</span>)}</div>:<p className="text-sm text-zinc-400">{t("No linked accounts yet.","暂无已关联账号。")}</p>}
    <h3 className="font-medium">{t("Wallet-linked channel assets","钱包关联的频道资产")}</h3>
    <p className="text-xs text-zinc-400">{t("Read-only overview. To manage assets, log in with the associated Telegram account.","此处仅供总览。管理资产时请登录其关联的 Telegram 账号。")} {t("Assets with another recorded payout wallet are not included.","不包含已记录其他收款钱包的资产。")}</p>
    <select aria-label={t("Linked Telegram accounts","已关联 Telegram 账号")} value={filter} onChange={e=>setFilter(e.target.value)} className="w-full rounded border border-white/10 bg-[#151923] p-2"><option value="all">{t("All linked accounts","全部已关联账号")}</option>{snapshot.accounts.map(a=><option key={a.telegram_id} value={a.telegram_id}>{label(a)}</option>)}</select>
    {assets.length?assets.map(a=><div key={a.chat_id} className="flex flex-wrap justify-between gap-2 rounded border border-white/10 p-2 text-sm"><div><strong><bdi>@{a.username}</bdi></strong>{a.chat_type==="supergroup"&&<p className="text-xs text-amber-200">{t("Public group","公开群组")}</p>}<p className="break-words text-zinc-400">{a.title} · <bdi>{names.get(a.telegram_id)??a.telegram_id}</bdi></p></div><div>{stateLabels[a.state]} · <bdi>{nanoPriceInput(a.price_nano)||"—"} GRAM</bdi></div></div>):<p className="text-sm text-zinc-400">{t("No linked channel assets.","暂无已关联频道资产。")}</p>}
   </>}
  </>}
 </section>;
}
