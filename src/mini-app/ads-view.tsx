import {useCallback,useEffect,useLayoutEffect,useRef,useState} from "react"
import {tr,label,type Locale} from "./copy"
import {walletRequest,walletIsVerified,shortWallet,type WalletContext,type WalletStatus} from "./wallet-api"
import {createMiniWalletLifetime} from "./wallet-lifetime"
const amount=(x:string)=>{const d=x.padStart(10,"0");return (d.slice(0,-9)+"."+d.slice(-9).replace(/0+$/,"")).replace(/\.$/,"")+" TON"}
export default function AdsView({lang,ctx,onWallet,onSite}:{lang:Locale;ctx:WalletContext;onWallet:()=>void;onSite:()=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [status,setStatus]=useState<WalletStatus|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(false)
 const {endpoint,apiKey,initData,expiresAt,page}=ctx
 type Scope={ctx:WalletContext;life:ReturnType<typeof createMiniWalletLifetime>}
 const scopeRef=useRef<Scope|null>(null)
 const load=useCallback(async(action:"status"|"ads_grant"|"ads_read"|"ads_revoke")=>{
  const scope=scopeRef.current
  if(!scope?.life.valid()){setStatus(null);setBusy(false);setError(true);return}
  const ticket=scope.life.begin(),current=()=>scopeRef.current===scope&&scope.life.current(ticket)
  setBusy(true);setError(false);setStatus(null)
  try{
   let p=await walletRequest(scope.ctx,action)
   if(!current())return
   if((action==="status"||action==="ads_grant")&&p.adsAuthorized){p=await walletRequest(scope.ctx,"ads_read");if(!current())return}
   setStatus(p)
  }catch{if(current()){setStatus(null);setError(true)}}finally{if(current())setBusy(false)}
 },[])
 useLayoutEffect(()=>{
  const scope:Scope={ctx:{endpoint,apiKey,initData,expiresAt,page},life:createMiniWalletLifetime(expiresAt,Date.now)}
  scopeRef.current=scope;void load("status")
  const expire=()=>{if(!scope.life.valid()){scope.life.close();setStatus(null);setBusy(false);setError(true)}}
  const timeout=window.setTimeout(expire,Math.max(0,expiresAt*1000-Date.now()));document.addEventListener("visibilitychange",expire)
  return()=>{scope.life.close();if(scopeRef.current===scope)scopeRef.current=null;clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[endpoint,apiKey,initData,expiresAt,page,load])
 useEffect(()=>{
  if(!status||!status.ads&& !status.verified)return
  const deadline=Math.min(status.ads?Date.now()+30000:Infinity,status.expiresAt*1000,(status.proofExpiresAt??status.expiresAt)*1000)
  const expire=()=>{if(Date.now()>=deadline)setStatus(s=>s?{...s,ads:undefined,verified:walletIsVerified(s),adsAuthorized:walletIsVerified(s)&&s.adsAuthorized}:null)}
  const timeout=window.setTimeout(expire,Math.max(0,deadline-Date.now()));document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[status])
 const verified=walletIsVerified(status),data=verified&&status?.adsAuthorized?status.ads:undefined
 return <article className="mini-detail mini-account-card">
  {busy&&<p role="status" className="mini-hint">{t("loading")}</p>}
  {error&&<p className="mini-hint">{t("adsWebsiteHint")}</p>}
  {status&&!verified&&<><p className="mini-hint">{t("adsProofRequired")}</p><button className="mini-primary mini-wallet-link" disabled={busy} onClick={onWallet}>{t("verifyWalletIdentity")}</button></>}
  {verified&&status?.wallet&&<><dl><div><dt>{t("walletIdentityVerified")}</dt><dd dir="ltr">{shortWallet(status.wallet)}</dd></div></dl><p className="mini-hint">{t("adsReadConsent")}</p>
   {!status.adsAuthorized?<button className="mini-primary mini-wallet-link" disabled={busy} onClick={()=>void load("ads_grant")}>{t("adsAuthorizeRead")}</button>:<div className="mini-detail-actions"><button className="mini-plain" disabled={busy} onClick={()=>void load("ads_read")}>{t("refresh")}</button><button className="mini-plain" disabled={busy} onClick={()=>void load("ads_revoke")}>{t("adsRevokeRead")}</button></div>}
  </>}
  {data&&<><dl>
   <div><dt>{t("adsPaidBalance")}</dt><dd dir="ltr">{amount(data.paidNano)}</dd></div>
   <div><dt>{t("adsGiftBalance")}</dt><dd dir="ltr">{amount(data.giftNano)}</dd></div>
   <div><dt>{t("adsCouponBalance")}</dt><dd dir="ltr">{amount(data.couponNano)}</dd></div>
   <div><dt>{t("adsImpressions")}</dt><dd>{data.impressions}</dd></div>
   <div><dt>{t("adsClicks")}</dt><dd>{data.clicks}</dd></div>
   <div><dt>{t("adsSpend")}</dt><dd dir="ltr">{amount(data.spendNano)}</dd></div>
  </dl><p className="mini-hint">{t("adsPeriod")}</p>{data.campaigns.map((c,i)=><dl key={i}><div><dt dir="auto">{c.title}</dt><dd>{label(lang,c.status)==t("unknown")?c.status:label(lang,c.status)}</dd></div></dl>)}{data.more&&<p className="mini-hint">{t("adsMoreCampaigns")}</p>}<p className="mini-hint">{t("snapshotHint")}</p></>}
  <button className="mini-plain mini-wallet-link" onClick={onSite}>{t("openWebsite")}</button>
 </article>
}
