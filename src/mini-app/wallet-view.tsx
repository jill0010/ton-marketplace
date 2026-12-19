import {useEffect,useLayoutEffect,useRef,useState} from "react"
import TonConnect,{type Wallet} from "@tonconnect/sdk"
import {TonConnectUIProvider,useTonConnectUI,THEME} from "@tonconnect/ui-react"
import {tr,type Locale} from "./copy"
import {walletRequest,walletIsVerified,shortWallet,type WalletContext,type WalletStatus} from "./wallet-api"
import {WalletProofFlow,type ProofPhase} from "./wallet-proof-flow"
import {createMiniWalletLifetime,miniSnapshotCurrent} from "./wallet-lifetime"

// Transport remains separate from the website and in memory. Native TON Proof
// is an explicit identity-only request; never requests transaction or arbitrary message signatures.
function createMiniTransport(){
 const memory=new Map<string,string>()
 const connector=new TonConnect({
 manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json",
 walletsListSource:"https://freegment.com/mini-app-wallets-v2.json?icons=local2",analytics:{mode:"off"},
 storage:{getItem:async key=>memory.get(key)??null,setItem:async(key,value)=>{memory.set(key,value)},removeItem:async key=>{memory.delete(key)}}
 })
 return {connector,memory}
}
type Props={lang:Locale;onWebsite:()=>void;ctx:WalletContext;onTransportChange:(address:string|null)=>void}
function WalletControls({lang,onWebsite,ctx,onTransportChange,connector,memory}:Props&ReturnType<typeof createMiniTransport>){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [ui]=useTonConnectUI(),[wallet,setWallet]=useState<Wallet|null>(connector.wallet)
 const [failed,setFailed]=useState(false),[modalOpen,setModalOpen]=useState(false)
 const [status,setStatus]=useState<WalletStatus|null>(null),[busy,setBusy]=useState(false),[proofError,setProofError]=useState(false)
 const [phase,setPhase]=useState<ProofPhase>("idle")
 const scope=useRef<ReturnType<typeof createMiniWalletLifetime>|null>(null),transport=useRef(false),flow=useRef<WalletProofFlow|null>(null),operation=useRef(false),ordinary=useRef(false)
 const transportKey=useRef<string|null>(null),ownedKey=useRef<string|null>(null)
 const callback=useRef(onTransportChange)
 useLayoutEffect(()=>{callback.current=onTransportChange},[onTransportChange])
 const current=()=>scope.current?.valid()===true
 const address=wallet?.account.address
 const short=address&&/^-?\d+:[a-fA-F0-9]{64}$/.test(address)?shortWallet(address):null
 useEffect(()=>{ui.uiOptions={language:lang==="ru"?"ru":"en",actionsConfiguration:{returnStrategy:"back"}}},[lang,ui])
 useLayoutEffect(()=>{
  const life=createMiniWalletLifetime(ctx.expiresAt,Date.now)
  scope.current=life;transport.current=connector.connected
  const current=()=>scope.current===life&&life.valid()
  const accept=(p:WalletStatus)=>current()&&miniSnapshotCurrent(life,life.begin(),p.expiresAt,ctx.expiresAt,Date.now())
  const keyOf=(w:Wallet|null)=>w?`${w.account.chain}:${w.account.address.toLowerCase()}`:null
  setStatus(null);setBusy(false);setProofError(false);setFailed(false);setPhase("idle");setModalOpen(false)
  operation.current=false;ordinary.current=false;transportKey.current=null;ownedKey.current=null
  const proof=new WalletProofFlow({
   now:Date.now,wallet:()=>connector.wallet,
   disconnect:()=>ui.disconnect(),
   issue:c=>walletRequest(c,"issue"),verify:(c,p)=>walletRequest(c,"verify",p),status:c=>walletRequest(c,"status"),unlink:c=>walletRequest(c,"unlink"),
   setChallenge:p=>{
    if(typeof p.payload!=="string"||!/^mini-app-v1:[0-9a-f]{64}$/.test(p.payload))throw Error("Invalid identity challenge")
    ui.setConnectionNetwork("-239")
    ui.setConnectRequestParameters({state:"ready",value:{tonProof:p.payload}})
   },
   open:()=>ui.openModal(),
   reset:success=>{
    try{if(ui.modalState.status==="opened")ui.closeModal(success?"wallet-selected":"action-cancelled")}catch{}
    try{ui.setConnectRequestParameters(null)}catch{}
    if(current())setModalOpen(false)
   },
   phase:p=>{if(current())setPhase(p)},result:p=>{if(!accept(p))return;if(p.verified&&connector.wallet?.account.chain==="-239"&&p.wallet===connector.wallet.account.address.toLowerCase())ownedKey.current=keyOf(connector.wallet);setStatus(p)},
   failure:()=>{if(current()){setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined,proofExpiresAt:undefined}:null);setProofError(true)}}
  })
  flow.current=proof
  // UI onStatusChange awaits wallet-directory metadata; the pinned SDK's raw
  // event provides the authenticated transport reply without that dependency.
  const updateWallet=(connected:Wallet|null)=>{
   if(!current())return
   setWallet(connected)
   const raw=connected?.account.address;callback.current(raw&&/^-?\d+:[a-fA-F0-9]{64}$/.test(raw)?raw.toLowerCase():null)
   if(connected){
    const key=keyOf(connected)
    if(transportKey.current&&transportKey.current!==key){life.invalidate();ownedKey.current=null;setStatus(null);setProofError(true)}
    transportKey.current=key;transport.current=true;ordinary.current=false;setFailed(false);proof.observe(connected);return
   }
   const wasConnected=transport.current,owned=transportKey.current!==null&&transportKey.current===ownedKey.current
   transport.current=false;transportKey.current=null;ownedKey.current=null;if(wasConnected)life.invalidate()
   const inProof=proof.phase!=="idle"
   proof.observe(null)
   if(wasConnected&&!inProof&&!operation.current){
    setStatus(null)
    if(!owned)return
    const ticket=life.begin()
    operation.current=true;setBusy(true);setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined,proofExpiresAt:undefined}:null)
    void walletRequest(ctx,"unlink").then(p=>{if(current()&&miniSnapshotCurrent(life,ticket,p.expiresAt,ctx.expiresAt,Date.now()))setStatus(p)}).catch(()=>{if(current()&&life.current(ticket))setProofError(true)}).finally(()=>{if(current()){operation.current=false;setBusy(false)}})
   }
  }
  const unsubscribe=connector.onStatusChange(updateWallet,()=>{
   // Bridge errors can be transient. Allow the chooser to retry while the
   // proof deadline bounds the wait; do not discard a valid pending proof.
   if(current()&&proof.phase==="idle"&&ui.modalState.status==="closed"&&ui.modalState.closeReason!=="action-cancelled")setFailed(true)
  })
  const modalUnsubscribe=ui.onModalStateChange(state=>{
   if(!current())return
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
  const expire=()=>{if(scope.current===life&&flow.current!==null&&!life.valid()){life.close();proof.dispose();flow.current=null;ownedKey.current=null;setStatus(null);setWallet(null);setBusy(false);setPhase("idle");setModalOpen(false);callback.current(null);try{ui.closeModal()}catch{}}}
  const observe=()=>{
   if(!current()){expire();return}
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
    if(current()&&proof.phase==="waiting"&&!connector.wallet&&document.visibilityState!=="hidden"&&Date.now()-lastVisible>1000)
     void connector.unPauseConnection().then(observe).catch(()=>{})
   },300)
  }
  try{telegram?.onEvent?.("activated",activated)}catch{}
  const timer=window.setInterval(observe,1000)
  document.addEventListener("visibilitychange",visible)
  window.addEventListener("focus",returned);window.addEventListener("pageshow",returned)
  updateWallet(connector.wallet)
  const initial=life.begin()
  if(current())void walletRequest(ctx,"status").then(p=>{if(current()&&miniSnapshotCurrent(life,initial,p.expiresAt,ctx.expiresAt,Date.now())&&proof.phase==="idle"&&!operation.current)setStatus(p)}).catch(()=>{})
  return()=>{
   life.close();if(scope.current===life)scope.current=null;flow.current=null;callback.current(null)
   unsubscribe();modalUnsubscribe();clearInterval(timer);clearTimeout(resumeTimer)
   try{telegram?.offEvent?.("activated",activated)}catch{}
   document.removeEventListener("visibilitychange",visible);window.removeEventListener("focus",returned);window.removeEventListener("pageshow",returned)
   proof.dispose();try{ui.closeModal();ui.setConnectRequestParameters(null)}catch{}
   const clear=()=>memory.clear()
   if(ui.connected)void ui.disconnect().catch(()=>{}).finally(clear);else clear()
  }
 },[ui,connector,memory,ctx])
 useEffect(()=>{
  if(!status?.proofExpiresAt)return
  const expire=()=>{if(!walletIsVerified(status))setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined}:null)}
  const timeout=window.setTimeout(expire,Math.max(0,status.proofExpiresAt*1000-Date.now()));document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[status])
 const active=!!wallet&&!!short,verified=current()&&walletIsVerified(status)&&(!wallet||wallet.account.chain==="-239"&&status?.wallet===address?.toLowerCase()),locked=!current()||busy||phase!=="idle"||modalOpen
 const connect=async()=>{
  if(!current()||operation.current||flow.current?.phase!=="idle"||modalOpen)return
  setFailed(false);setProofError(false)
  if(ui.connected||verified){
   const life=scope.current!;const ticket=life.begin();const valid=()=>scope.current===life&&life.current(ticket)
   operation.current=true;setBusy(true);setStatus(null);ownedKey.current=null
   try{
    if(status){const p=await walletRequest(ctx,"unlink");if(!valid())return;if(miniSnapshotCurrent(life,ticket,p.expiresAt,ctx.expiresAt,Date.now()))setStatus(p)}
    if(valid()&&ui.connected){transport.current=false;transportKey.current=null;await ui.disconnect()}
   }catch{if(valid())setProofError(true)}finally{if(scope.current===life&&life.valid()){operation.current=false;setBusy(false)}}
   return
  }
  ordinary.current=true
  ui.setConnectRequestParameters(null)
  const life=scope.current!;life.invalidate()
  void ui.openModal().catch(()=>{if(scope.current===life&&life.valid()){ordinary.current=false;setFailed(true);setModalOpen(false)}})
 }
 const verify=()=>{
  if(operation.current||flow.current?.phase!=="idle")return
  ordinary.current=false;setProofError(false);setFailed(false)
  scope.current?.invalidate();ownedKey.current=null;setStatus(null)
  void flow.current?.start(ctx)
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
function WalletInstance(props:Props){
 const [{connector,memory}]=useState(createMiniTransport)
 return <TonConnectUIProvider connector={connector} analytics={{mode:"off"}} restoreConnection={false} language="en" uiPreferences={{theme:THEME.DARK,isCompact:true}}><WalletControls {...props} connector={connector} memory={memory}/></TonConnectUIProvider>
}

// The signed launch, endpoint and expiry define a transport lifetime. A new
// launch receives a new component, storage and proof flow; no old callback
// can publish into the new instance.
export default function WalletView(props:Props){
 const {endpoint,apiKey,initData,expiresAt,page}=props.ctx
 const identity=JSON.stringify([endpoint,apiKey,initData,expiresAt,page])
 // The keyed child gets a stable captured context, not a fresh object on every render.
 return <WalletIdentity key={identity} {...props}/>
}
function WalletIdentity(props:Props){
 const [ctx]=useState(props.ctx)
 return <WalletInstance {...props} ctx={ctx}/>
}
