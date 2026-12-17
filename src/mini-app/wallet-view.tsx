import {useEffect,useRef,useState} from "react"
import TonConnect from "@tonconnect/sdk"
import {TonConnectUIProvider,useTonConnectUI,useTonWallet,THEME} from "@tonconnect/ui-react"
import {tr,type Locale} from "./copy"
import {walletRequest,walletIsVerified,shortWallet,type WalletContext,type WalletStatus} from "./wallet-api"

// Transport remains separate from the website and in memory. Native TON Proof
// is an explicit identity-only request; never requests transaction or arbitrary message signatures.
const memory=new Map<string,string>()
const connector=new TonConnect({
 manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json",
 walletsListSource:"https://freegment.com/mini-app-wallets-v2.json?icons=local2",analytics:{mode:"off"},
 storage:{getItem:async key=>memory.get(key)??null,setItem:async(key,value)=>{memory.set(key,value)},removeItem:async key=>{memory.delete(key)}}
})
type Props={lang:Locale;onWebsite:()=>void;ctx:WalletContext}
function WalletControls({lang,onWebsite,ctx}:Props){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [ui]=useTonConnectUI(),wallet=useTonWallet()
 const [failed,setFailed]=useState(false),[modalOpen,setModalOpen]=useState(false)
 const [status,setStatus]=useState<WalletStatus|null>(null),[busy,setBusy]=useState(false),[proofError,setProofError]=useState(false)
 const live=useRef(false),pending=useRef<string|null>(null),transport=useRef(false),context=useRef(ctx)
 context.current=ctx
 const address=wallet?.account.address
 const short=address&&/^-?\d+:[a-fA-F0-9]{64}$/.test(address)?shortWallet(address):null
 useEffect(()=>{ui.uiOptions={language:lang==="ru"?"ru":"en",actionsConfiguration:{returnStrategy:"back"}}},[lang,ui])
 useEffect(()=>{
  live.current=true;void walletRequest(context.current,"status").then(p=>{if(live.current)setStatus(p)}).catch(()=>{})
  return()=>{live.current=false;pending.current=null;try{ui.closeModal();ui.setConnectRequestParameters(null)}catch{};if(ui.connected)void ui.disconnect().catch(()=>{}).finally(()=>memory.clear());else memory.clear()}
 },[ui])
 useEffect(()=>ui.onModalStateChange(state=>{setModalOpen(state.status==="opened");if(state.status==="closed"&&state.closeReason==="action-cancelled"){pending.current=null;ui.setConnectRequestParameters(null);setFailed(false);setBusy(false)}}),[ui])
 useEffect(()=>ui.onStatusChange(connected=>{
  if(!connected){
   const wasConnected=transport.current;transport.current=false
   if(wasConnected&&live.current&&!pending.current)void walletRequest(context.current,"unlink").then(p=>{if(live.current)setStatus(p)}).catch(()=>{if(live.current){setStatus(null);setProofError(true)}})
   return
  }
  transport.current=true;setFailed(false)
  const expected=pending.current
  if(!expected)return
  pending.current=null;ui.setConnectRequestParameters(null)
  const item=connected.connectItems?.tonProof
  if(!item||!("proof" in item)||item.proof.payload!==expected){setProofError(true);setBusy(false);return}
  const a=connected.account
  void walletRequest(context.current,"verify",{network:a.chain,address:a.address.toLowerCase(),state_init:a.walletStateInit,public_key:a.publicKey?.toLowerCase()??null,proof:item.proof}).then(p=>{
   if(live.current){setStatus(p);setProofError(!p.verified)}
  }).catch(()=>{if(live.current)setProofError(true)}).finally(()=>{if(live.current)setBusy(false)})
 },()=>{if(ui.modalState.status==="closed"&&ui.modalState.closeReason!=="action-cancelled"){pending.current=null;ui.setConnectRequestParameters(null);setFailed(true);setBusy(false)}}),[ui])
 useEffect(()=>{
  if(!status?.proofExpiresAt)return
  const expire=()=>{if(!walletIsVerified(status))setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined}:null)}
  const timeout=window.setTimeout(expire,Math.max(0,status.proofExpiresAt*1000-Date.now()));document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[status])
 const active=!!wallet&&!!short,verified=walletIsVerified(status)
 const connect=async()=>{
  setFailed(false);setProofError(false)
  if(ui.connected||verified){
   setBusy(true);try{
    if(status){const p=await walletRequest(context.current,"unlink");setStatus(p)}
    if(ui.connected){transport.current=false;await ui.disconnect()}
   }catch{setProofError(true)}finally{setBusy(false)}
   return
  }
  ui.setConnectRequestParameters(null)
  void ui.openModal().catch(()=>setFailed(true))
 }
 const verify=async()=>{
  setBusy(true);setProofError(false);setFailed(false)
  try{
   if(ui.connected){transport.current=false;await ui.disconnect()}
   const p=await walletRequest(context.current,"issue");setStatus(p)
   if(typeof p.payload!=="string"||!/^mini-app-v1:[0-9a-f]{64}$/.test(p.payload))throw Error("Invalid identity challenge")
   pending.current=p.payload
   ui.setConnectRequestParameters({state:"ready",value:{tonProof:p.payload}})
   await ui.openModal()
  }catch{pending.current=null;ui.setConnectRequestParameters(null);setProofError(true);setBusy(false)}
 }
 return <article className="mini-detail mini-account-card">
  <p className="mini-hint">{t("walletLocalHint")}</p>
  {active&&<dl><div><dt>{t(verified&&status?.wallet===address?.toLowerCase()?"walletIdentityVerified":"walletUnverified")}</dt><dd dir="ltr">{short}</dd></div><div><dt>{t("status")}</dt><dd>{t(wallet?.account.chain==="-239"?"walletMainnet":"walletOtherNetwork")}</dd></div></dl>}
  {verified&&status?.wallet&&<dl><div><dt>{t("walletIdentityVerified")}</dt><dd dir="ltr">{shortWallet(status.wallet)}</dd></div><div><dt>{t("walletIdentityExpiry")}</dt><dd>{new Date(status.proofExpiresAt!*1000).toLocaleTimeString(lang)}</dd></div></dl>}
  {!active&&<p className="mini-hint">{t("walletLinkHint")}</p>}
  {status&&<p className="mini-hint">{t("walletProofConsent")}</p>}
  {proofError&&<p role="alert" className="mini-hint">{t("walletProofFailed")}</p>}
  {failed&&!active&&!modalOpen&&<p role="status" className="mini-hint">{t("walletRetryHint")}</p>}
  <div className="mini-detail-actions">
   {status&&!verified&&<button type="button" className="mini-primary" disabled={busy||modalOpen} onClick={()=>void verify()}>{t("verifyWalletIdentity")}</button>}
   <button type="button" className={status&&!verified?"mini-plain":"mini-primary"} disabled={busy||modalOpen} onClick={()=>void connect()}>{t(ui.connected||verified?"disconnectWallet":"connectWallet")}</button>
   <button type="button" className="mini-plain" onClick={onWebsite}>{t("websiteWallet")}</button>
  </div>
 </article>
}
export default function WalletView(props:Props){
 return <TonConnectUIProvider connector={connector} analytics={{mode:"off"}} restoreConnection={false} language="en" uiPreferences={{theme:THEME.DARK,isCompact:true}}><WalletControls {...props}/></TonConnectUIProvider>
}
