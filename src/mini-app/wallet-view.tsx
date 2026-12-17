import {useEffect,useRef,useState} from "react"
import TonConnect,{type Wallet} from "@tonconnect/sdk"
import {TonConnectUIProvider,useTonConnectUI,THEME} from "@tonconnect/ui-react"
import {tr,type Locale} from "./copy"
import {walletRequest,walletIsVerified,shortWallet,type WalletContext,type WalletStatus} from "./wallet-api"
import {WalletProofFlow,type ProofPhase} from "./wallet-proof-flow"

// Transport remains separate from the website and in memory. Native TON Proof
// is an explicit identity-only request; never requests transaction or arbitrary message signatures.
const memory=new Map<string,string>()
let transportGeneration=0
const connector=new TonConnect({
 manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json",
 walletsListSource:"https://freegment.com/mini-app-wallets-v2.json?icons=local2",analytics:{mode:"off"},
 storage:{getItem:async key=>memory.get(key)??null,setItem:async(key,value)=>{memory.set(key,value)},removeItem:async key=>{memory.delete(key)}}
})
type Props={lang:Locale;onWebsite:()=>void;ctx:WalletContext;onTransportChange:(address:string|null)=>void}
function WalletControls({lang,onWebsite,ctx,onTransportChange}:Props){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [ui]=useTonConnectUI(),[wallet,setWallet]=useState<Wallet|null>(connector.wallet)
 const [failed,setFailed]=useState(false),[modalOpen,setModalOpen]=useState(false)
 const [status,setStatus]=useState<WalletStatus|null>(null),[busy,setBusy]=useState(false),[proofError,setProofError]=useState(false)
 const [phase,setPhase]=useState<ProofPhase>("idle")
 const live=useRef(false),transport=useRef(false),context=useRef(ctx),flow=useRef<WalletProofFlow|null>(null),operation=useRef(false),ordinary=useRef(false)
 context.current=ctx
 const address=wallet?.account.address
 const short=address&&/^-?\d+:[a-fA-F0-9]{64}$/.test(address)?shortWallet(address):null
 useEffect(()=>{ui.uiOptions={language:lang==="ru"?"ru":"en",actionsConfiguration:{returnStrategy:"back"}}},[lang,ui])
 useEffect(()=>{
  live.current=true;transport.current=connector.connected
  const generation=++transportGeneration
  const proof=new WalletProofFlow({
   now:Date.now,wallet:()=>connector.wallet,
   disconnect:()=>ui.disconnect(),
   issue:c=>walletRequest(c,"issue"),verify:(c,p)=>walletRequest(c,"verify",p),status:c=>walletRequest(c,"status"),unlink:c=>walletRequest(c,"unlink"),
   setChallenge:p=>{
    if(typeof p.payload!=="string"||!/^mini-app-v1:[0-9a-f]{64}$/.test(p.payload))throw Error("Invalid identity challenge")
    ui.setConnectRequestParameters({state:"ready",value:{tonProof:p.payload}})
   },
   open:()=>ui.openModal(),
   reset:success=>{
    try{if(ui.modalState.status==="opened")ui.closeModal(success?"wallet-selected":"action-cancelled")}catch{}
    try{ui.setConnectRequestParameters(null)}catch{}
    if(live.current)setModalOpen(false)
   },
   phase:p=>{if(live.current)setPhase(p)},result:p=>{if(live.current)setStatus(p)},
   failure:()=>{if(live.current){setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined,proofExpiresAt:undefined}:null);setProofError(true)}}
  })
  flow.current=proof
  // UI onStatusChange awaits wallet-directory metadata; the pinned SDK's raw
  // event provides the authenticated transport reply without that dependency.
  const updateWallet=(connected:Wallet|null)=>{
   if(!live.current)return
   setWallet(connected)
   const raw=connected?.account.address;onTransportChange(raw&&/^-?\d+:[a-fA-F0-9]{64}$/.test(raw)?raw.toLowerCase():null)
   if(connected){transport.current=true;ordinary.current=false;setFailed(false);proof.observe(connected);return}
   const wasConnected=transport.current;transport.current=false
   const inProof=proof.phase!=="idle"
   proof.observe(null)
   if(wasConnected&&!inProof&&!operation.current){
    operation.current=true;setBusy(true);setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined,proofExpiresAt:undefined}:null)
    void walletRequest(context.current,"unlink").then(p=>{if(live.current)setStatus(p)}).catch(()=>{if(live.current)setProofError(true)}).finally(()=>{operation.current=false;if(live.current)setBusy(false)})
   }
  }
  const unsubscribe=connector.onStatusChange(updateWallet,()=>{
   // Bridge errors can be transient. Allow the chooser to retry while the
   // proof deadline bounds the wait; do not discard a valid pending proof.
   if(proof.phase==="idle"&&ui.modalState.status==="closed"&&ui.modalState.closeReason!=="action-cancelled")setFailed(true)
  })
  const modalUnsubscribe=ui.onModalStateChange(state=>{
   if(!live.current)return
   // A slow SDK wallet-list lookup can open a chooser after its proof was
   // cancelled or timed out. Do not re-lock the page for that stale modal.
   if(state.status==="opened"&&proof.phase!=="waiting"&&!ordinary.current){try{ui.closeModal()}catch{};setModalOpen(false);return}
   setModalOpen(state.status==="opened")
   if(state.status==="closed"){
    ordinary.current=false
    if(state.closeReason==="action-cancelled"){proof.cancel();setFailed(false)}
    else proof.returned()
   }
  })
  // The Telegram WebView may suspend callback delivery while the native
  // wallet is foregrounded. Read the current raw SDK result on resume as
  // well as on regular timer ticks. No session restoration or proof replay.
  const observe=()=>{
   if(!live.current)return
   if(connector.wallet!==null)updateWallet(connector.wallet)
   else if(transport.current)updateWallet(null)
   proof.tick()
   if(proof.phase==="waiting"&&ui.modalState.status==="closed")proof.returned()
  }
  let lastVisible=0,resumeTimer:number|undefined
  const returned=()=>{if(document.visibilityState!=="hidden"){observe();proof.returned()}}
  const visible=()=>{if(document.visibilityState!=="hidden"){lastVisible=Date.now();returned()}}
  const telegram=(window as Window & {Telegram?:{WebApp?:{onEvent?:(name:string,cb:()=>void)=>void;offEvent?:(name:string,cb:()=>void)=>void}}}).Telegram?.WebApp
  const activated=()=>{
   returned();clearTimeout(resumeTimer)
   // Older WebViews can omit a DOM visibility event. Resume only the
   // current in-memory bridge, never restore a previous wallet session.
   resumeTimer=window.setTimeout(()=>{
    if(live.current&&proof.phase==="waiting"&&!connector.wallet&&document.visibilityState!=="hidden"&&Date.now()-lastVisible>1000)
     void connector.unPauseConnection().then(observe).catch(()=>{})
   },300)
  }
  try{telegram?.onEvent?.("activated",activated)}catch{}
  const timer=window.setInterval(observe,1000)
  document.addEventListener("visibilitychange",visible)
  window.addEventListener("focus",returned);window.addEventListener("pageshow",returned)
  updateWallet(connector.wallet)
  void walletRequest(context.current,"status").then(p=>{if(live.current&&proof.phase==="idle"&&!operation.current)setStatus(p)}).catch(()=>{})
  return()=>{
   live.current=false;flow.current=null;onTransportChange(null)
   unsubscribe();modalUnsubscribe();clearInterval(timer);clearTimeout(resumeTimer)
   try{telegram?.offEvent?.("activated",activated)}catch{}
   document.removeEventListener("visibilitychange",visible);window.removeEventListener("focus",returned);window.removeEventListener("pageshow",returned)
   proof.dispose();try{ui.closeModal();ui.setConnectRequestParameters(null)}catch{}
   const clear=()=>{if(generation===transportGeneration)memory.clear()}
   if(ui.connected)void ui.disconnect().catch(()=>{}).finally(clear);else clear()
  }
 },[ui])
 useEffect(()=>{
  if(!status?.proofExpiresAt)return
  const expire=()=>{if(!walletIsVerified(status))setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined}:null)}
  const timeout=window.setTimeout(expire,Math.max(0,status.proofExpiresAt*1000-Date.now()));document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[status])
 const active=!!wallet&&!!short,verified=walletIsVerified(status),locked=busy||phase!=="idle"||modalOpen
 const connect=async()=>{
  if(operation.current||flow.current?.phase!=="idle")return
  setFailed(false);setProofError(false)
  if(ui.connected||verified){
   operation.current=true;setBusy(true)
   try{
    if(status){const p=await walletRequest(context.current,"unlink");setStatus(p)}
    if(ui.connected){transport.current=false;await ui.disconnect()}
   }catch{setProofError(true)}finally{operation.current=false;setBusy(false)}
   return
  }
  ordinary.current=true
  ui.setConnectRequestParameters(null)
  void ui.openModal().catch(()=>{ordinary.current=false;setFailed(true);setModalOpen(false)})
 }
 const verify=()=>{
  if(operation.current||flow.current?.phase!=="idle")return
  ordinary.current=false;setProofError(false);setFailed(false)
  void flow.current?.start(context.current)
 }
 return <article className="mini-detail mini-account-card">
  <p className="mini-hint">{t("walletLocalHint")}</p>
  {active&&<dl><div><dt>{t(verified&&status?.wallet===address?.toLowerCase()?"walletIdentityVerified":"walletUnverified")}</dt><dd dir="ltr">{short}</dd></div><div><dt>{t("status")}</dt><dd>{t(wallet?.account.chain==="-239"?"walletMainnet":"walletOtherNetwork")}</dd></div></dl>}
  {verified&&status?.wallet&&<dl><div><dt>{t("walletIdentityVerified")}</dt><dd dir="ltr">{shortWallet(status.wallet)}</dd></div><div><dt>{t("walletIdentityExpiry")}</dt><dd>{new Date(status.proofExpiresAt!*1000).toLocaleTimeString(lang)}</dd></div></dl>}
  {!active&&<p className="mini-hint">{t("walletLinkHint")}</p>}
  {status&&<p className="mini-hint">{t("walletProofConsent")}</p>}
  {phase!=="idle"&&<p role="status" className="mini-hint">{t(phase==="waiting"?"walletProofWaiting":"walletProofChecking")}</p>}
  {proofError&&<p role="alert" className="mini-hint">{t("walletProofFailed")}</p>}
  {failed&&!active&&!modalOpen&&<p role="status" className="mini-hint">{t("walletRetryHint")}</p>}
  <div className="mini-detail-actions">
   {status&&!verified&&<button type="button" className="mini-primary" disabled={locked} onClick={verify}>{t("verifyWalletIdentity")}</button>}
   {phase==="waiting"&&<button type="button" className="mini-plain" onClick={()=>flow.current?.cancel()}>{t("walletProofCancel")}</button>}
   <button type="button" className={status&&!verified?"mini-plain":"mini-primary"} disabled={locked} onClick={()=>void connect()}>{t(active||verified?"disconnectWallet":"connectWallet")}</button>
   <button type="button" className="mini-plain" onClick={onWebsite}>{t("websiteWallet")}</button>
  </div>
 </article>
}
export default function WalletView(props:Props){
 return <TonConnectUIProvider connector={connector} analytics={{mode:"off"}} restoreConnection={false} language="en" uiPreferences={{theme:THEME.DARK,isCompact:true}}><WalletControls {...props}/></TonConnectUIProvider>
}
