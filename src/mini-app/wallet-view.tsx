import {useEffect,useState} from "react"
import TonConnect from "@tonconnect/sdk"
import {TonConnectUIProvider,useTonConnectUI,useTonWallet,THEME} from "@tonconnect/ui-react"
import {tr,type Locale} from "./copy"

// Separate in-memory connection context. Never read/save the website's
// persisted connection, reuse its session, request ton_proof or send a transaction.
const memory=new Map<string,string>()
const connector=new TonConnect({
 manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json",
 // Pin the reviewed wallet registry to the CSP shipped with this Mini App.
 walletsListSource:"https://freegment.com/mini-app-wallets-v2.json",analytics:{mode:"off"},
 storage:{getItem:async key=>memory.get(key)??null,setItem:async(key,value)=>{memory.set(key,value)},removeItem:async key=>{memory.delete(key)}}
})
function WalletControls({lang,onWebsite}:{lang:Locale;onWebsite:()=>void}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [ui]=useTonConnectUI(),wallet=useTonWallet()
 const [failed,setFailed]=useState(false)
 const address=wallet?.account.address
 const short=address&&/^-?\d+:[a-fA-F0-9]{64}$/.test(address)?address.slice(0,10)+"…"+address.slice(-8):null
 useEffect(()=>{ui.uiOptions={language:lang==="ru"?"ru":"en",actionsConfiguration:{returnStrategy:"back"}}},[lang,ui])
 // Receive transport errors after the modal opens; a resolved openModal is not a connection.
 // Only expose a generic localized error, never bridge URLs, keys or wallet payloads.
 useEffect(()=>ui.onStatusChange(connected=>{if(connected)setFailed(false)},()=>setFailed(true)),[ui])
 useEffect(()=>{const blocked=(event:SecurityPolicyViolationEvent)=>{if(event.effectiveDirective==="connect-src")setFailed(true)};document.addEventListener("securitypolicyviolation",blocked);return()=>document.removeEventListener("securitypolicyviolation",blocked)},[])
 useEffect(()=>()=>{try{ui.closeModal()}catch{};if(ui.connected)void ui.disconnect().catch(()=>{}).finally(()=>memory.clear());else memory.clear()},[ui])
 const active=!!wallet&&!!short
 return <article className="mini-detail mini-account-card">
  <p className="mini-hint">{t("walletLocalHint")}</p>
  {active&&<dl><div><dt>{t("walletUnverified")}</dt><dd dir="ltr">{short}</dd></div><div><dt>{t("status")}</dt><dd>{t(wallet.account.chain==="-239"?"walletMainnet":"walletOtherNetwork")}</dd></div></dl>}
  {failed&&<p role="alert" className="mini-hint">{t("walletUnavailable")}</p>}
  <div className="mini-detail-actions">
   <button type="button" className="mini-primary" onClick={()=>{setFailed(false);void (ui.connected?ui.disconnect():ui.openModal()).catch(()=>setFailed(true))}}>{t(ui.connected?"disconnectWallet":"connectWallet")}</button>
   <button type="button" className="mini-plain" onClick={onWebsite}>{t("websiteWallet")}</button>
  </div>
 </article>
}
export default function WalletView(props:{lang:Locale;onWebsite:()=>void}){
 return <TonConnectUIProvider connector={connector} analytics={{mode:"off"}} restoreConnection={false} language="en" uiPreferences={{theme:THEME.DARK,isCompact:true}}><WalletControls {...props}/></TonConnectUIProvider>
}
