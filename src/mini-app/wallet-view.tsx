import {useEffect,useLayoutEffect,useRef,useState} from "react"
import TonConnect from "@tonconnect/sdk"
import {TonConnectUIProvider,useTonConnectUI,useTonWallet,THEME} from "@tonconnect/ui-react"
import {tr,type Locale} from "./copy"
import {walletRequest,walletIsVerified,shortWallet,type WalletContext,type WalletStatus} from "./wallet-api"
import {createMiniWalletLifetime} from "./wallet-lifetime"

// Transport remains separate from the website and in memory. Native TON Proof
// is an explicit identity-only request; never requests transaction or arbitrary message signatures.
// Allocate separate transport and storage for each mounted wallet view.
function createMiniTransport(){
 const memory=new Map<string,string>()
 const connector=new TonConnect({
  manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json",
  walletsListSource:"https://freegment.com/mini-app-wallets-v2.json?icons=local2",analytics:{mode:"off"},
  storage:{getItem:async key=>memory.get(key)??null,setItem:async(key,value)=>{memory.set(key,value)},removeItem:async key=>{memory.delete(key)}}
 })
 return {connector,memory}
}
type Props={lang:Locale;onWebsite:()=>void;ctx:WalletContext}
function WalletControls({lang,onWebsite,ctx,memory}:Props&{memory:Map<string,string>}){
 const t=(k:Parameters<typeof tr>[1])=>tr(lang,k)
 const [ui]=useTonConnectUI(),wallet=useTonWallet()
 const [failed,setFailed]=useState(false),[modalOpen,setModalOpen]=useState(false)
 const [status,setStatus]=useState<WalletStatus|null>(null),[busy,setBusy]=useState(false),[proofError,setProofError]=useState(false)
 type Scope={ctx:WalletContext;life:ReturnType<typeof createMiniWalletLifetime>;pending:{payload:string;ticket:number}|null;transport:string|null;verifiedTransport:string|null}
 const scopeRef=useRef<Scope|null>(null)
 const {endpoint,apiKey,initData,expiresAt,page}=ctx
 const address=wallet?.account.address
 const short=address&&/^-?\d+:[a-fA-F0-9]{64}$/.test(address)?shortWallet(address):null
 useEffect(()=>{ui.uiOptions={language:lang==="ru"?"ru":"en",actionsConfiguration:{returnStrategy:"back"}}},[lang,ui])
 // Install the committed context and invalidate its predecessor before paint.
 // Context replacement is local cleanup, never an unlink using the new identity.
 useLayoutEffect(()=>{
  const scope:Scope={ctx:{endpoint,apiKey,initData,expiresAt,page},life:createMiniWalletLifetime(expiresAt,Date.now),pending:null,transport:null,verifiedTransport:null}
  scopeRef.current=scope
  setStatus(null);setBusy(false);setFailed(false);setProofError(false);setModalOpen(false)
  const current=(ticket:number)=>scopeRef.current===scope&&scope.life.current(ticket)
  const clear=()=>{scope.life.invalidate();scope.pending=null;scope.verifiedTransport=null;setStatus(null);setBusy(false);ui.setConnectRequestParameters(null)}
  const ticket=scope.life.begin()
  if(current(ticket))void walletRequest(scope.ctx,"status").then(p=>{if(current(ticket))setStatus(p)}).catch(()=>{if(current(ticket))setProofError(true)})
  const offModal=ui.onModalStateChange(state=>{
   if(!scope.life.valid())return
   setModalOpen(state.status==="opened")
   if(state.status==="closed"&&state.closeReason==="action-cancelled"){clear();setFailed(false)}
  })
  const offWallet=ui.onStatusChange(connected=>{
   if(!scope.life.valid())return
   if(!connected){
    const wasConnected=scope.transport!==null,owned=scope.transport!==null&&scope.transport===scope.verifiedTransport;scope.transport=null
    if(wasConnected&&!scope.pending){
     clear()
     if(owned){const id=scope.life.begin();void walletRequest(scope.ctx,"unlink").then(p=>{if(current(id))setStatus(p)}).catch(()=>{if(current(id))setProofError(true)})}
    }
    return
   }
   const a=connected.account,key=a.chain+":"+a.address.toLowerCase()
   if(scope.transport&&scope.transport!==key){scope.transport=key;clear();setProofError(true);return}
   scope.transport=key;setFailed(false)
   const expected=scope.pending
   if(!expected||!current(expected.ticket))return
   scope.pending=null;ui.setConnectRequestParameters(null)
   const item=connected.connectItems?.tonProof
   if(a.chain!=="-239"||!a.walletStateInit||!item||!("proof" in item)||item.proof.payload!==expected.payload){clear();setProofError(true);return}
   void walletRequest(scope.ctx,"verify",{network:a.chain,address:a.address.toLowerCase(),state_init:a.walletStateInit,public_key:a.publicKey?.toLowerCase()??null,proof:item.proof}).then(p=>{
    if(!current(expected.ticket)||scope.transport!==key)return
    if(!p.verified||p.wallet!==a.address.toLowerCase()){setStatus(null);setProofError(true);return}
    scope.verifiedTransport=key;setStatus(p);setProofError(false)
   }).catch(()=>{if(current(expected.ticket)){setStatus(null);setProofError(true)}}).finally(()=>{if(current(expected.ticket))setBusy(false)})
  },()=>{if(scope.life.valid()&&ui.modalState.status==="closed"&&ui.modalState.closeReason!=="action-cancelled"){clear();setFailed(true)}})
  const expire=()=>{if(!scope.life.valid()){scope.life.close();scope.pending=null;scope.transport=null;setStatus(null);setBusy(false);try{ui.closeModal();ui.setConnectRequestParameters(null)}catch{/* local scope already closed */}}}
  const timer=window.setTimeout(expire,Math.max(0,expiresAt*1000-Date.now()))
  document.addEventListener("visibilitychange",expire)
  return()=>{scope.life.close();scope.pending=null;scope.transport=null;if(scopeRef.current===scope)scopeRef.current=null;offModal();offWallet();clearTimeout(timer);document.removeEventListener("visibilitychange",expire);try{ui.closeModal();ui.setConnectRequestParameters(null)}catch{/* old scope closed */}}
 },[ui,endpoint,apiKey,initData,expiresAt,page])
 // Physical bridge cleanup is separate from identity-context replacement.
 useEffect(()=>()=>{if(ui.connected)void ui.disconnect().catch(()=>{}).finally(()=>memory.clear());else memory.clear()},[ui,memory])
 useEffect(()=>{
  if(!status?.proofExpiresAt)return
  const expire=()=>{if(!walletIsVerified(status))setStatus(s=>s?{...s,verified:false,adsAuthorized:false,wallet:undefined}:null)}
  const timeout=window.setTimeout(expire,Math.max(0,status.proofExpiresAt*1000-Date.now()));document.addEventListener("visibilitychange",expire)
  return()=>{clearTimeout(timeout);document.removeEventListener("visibilitychange",expire)}
 },[status])
 const active=!!wallet&&!!short,verified=walletIsVerified(status)&&(!wallet||wallet.account.chain==="-239"&&status?.wallet===address?.toLowerCase())
 const connect=async()=>{
  const scope=scopeRef.current
  if(!scope?.life.valid()||busy||modalOpen)return
  const id=scope.life.begin(),current=()=>scopeRef.current===scope&&scope.life.current(id)
  scope.pending=null;scope.verifiedTransport=null;setFailed(false);setProofError(false)
  if(ui.connected||verified){
   setBusy(true);setStatus(null)
   try{
    if(status){const p=await walletRequest(scope.ctx,"unlink");if(!current())return;setStatus(p)}
    if(current()&&ui.connected){scope.transport=null;await ui.disconnect()}
   }catch{if(current())setProofError(true)}finally{if(current())setBusy(false)}
   return
  }
  ui.setConnectRequestParameters(null)
  try{await ui.openModal()}catch{if(current())setFailed(true)}
 }
 const verify=async()=>{
  const scope=scopeRef.current
  if(!scope?.life.valid()||busy||modalOpen)return
  const id=scope.life.begin(),current=()=>scopeRef.current===scope&&scope.life.current(id)
  scope.pending=null;scope.verifiedTransport=null;setBusy(true);setStatus(null);setProofError(false);setFailed(false)
  try{
   if(ui.connected){scope.transport=null;await ui.disconnect()}
   if(!current())return
   const p=await walletRequest(scope.ctx,"issue")
   if(!current())return
   if(typeof p.payload!=="string"||!/^mini-app-v1:[0-9a-f]{64}$/.test(p.payload))throw Error("Invalid identity challenge")
   setStatus({...p,verified:false,adsAuthorized:false,wallet:undefined})
   ui.setConnectionNetwork("-239")
   scope.pending={payload:p.payload,ticket:id}
   ui.setConnectRequestParameters({state:"ready",value:{tonProof:p.payload}})
   await ui.openModal()
  }catch{if(current()){scope.pending=null;ui.setConnectRequestParameters(null);setProofError(true);setBusy(false)}}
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
 const [{connector,memory}]=useState(createMiniTransport)
 return <TonConnectUIProvider connector={connector} analytics={{mode:"off"}} restoreConnection={false} language="en" uiPreferences={{theme:THEME.DARK,isCompact:true}}><WalletControls {...props} memory={memory}/></TonConnectUIProvider>
}
