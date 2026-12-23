import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet"
import { useLanguage } from "../lib/useLanguage"
import { tonConnect, connectedWallet } from "./FragmentConnectStyle"

import {accountKeys,WalletNavigation,type MenuItem} from "./WalletNavigation"

// TON DNS is presentation only. Reverse results must resolve back to the
// server-verified wallet. Never pass an auth token to this public indexer.
async function resolveWalletDomain(raw:string,signal:AbortSignal):Promise<string>{
  if(!/^0:[a-f0-9]{64}$/i.test(raw))return "";
  const read=async(path:string)=>{
    const response=await fetch("https://tonapi.io/v2/"+path,{signal,credentials:"omit",redirect:"error",headers:{Accept:"application/json"},referrerPolicy:"no-referrer"});
    if(!response.ok)throw Error("TON DNS unavailable");
    return await response.json();
  };
  const reverse=await read("accounts/"+encodeURIComponent(raw)+"/dns/backresolve");
  if(!Array.isArray(reverse?.domains))return "";
  const names=[...new Set<string>(reverse.domains.filter((name:unknown):name is string=>typeof name==="string"&&/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ton$/i.test(name)).map((name:string)=>name.toLowerCase()))].slice(0,4);
  const results=await Promise.all(names.map(async name=>{
    try{
      const data=await read("dns/"+encodeURIComponent(name)+"/resolve");
      return typeof data?.wallet?.address==="string"&&data.wallet.address.toLowerCase()===raw.toLowerCase()?name:"";
    }catch{return ""}
  }));
  return results.find(Boolean)??"";
}
export function ConnectTonButton({inline=false,beforeConnect}:{inline?:boolean;beforeConnect?:()=>void}={}) {
  const { t } = useLanguage()
  const { walletAddress: connectedAddress, isWalletVerified, walletVerification, connecting, verifying, connectAndVerifyWallet, disconnectWallet } = useVerifiedTonWallet()
  // The top bar represents a verified login, not a bridge connection.
  const walletAddress = isWalletVerified ? connectedAddress : ""
  const rawWallet=isWalletVerified?walletVerification?.address??"":"";
  const [domain,setDomain]=useState<{address:string;name:string}|null>(null)
  useEffect(()=>{
    if(!rawWallet){setDomain(null);return}
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),6000);
    void resolveWalletDomain(rawWallet,controller.signal).then(name=>{
      if(!controller.signal.aborted)setDomain({address:rawWallet,name})
    }).catch(()=>{}).finally(()=>window.clearTimeout(timer));
    return()=>{window.clearTimeout(timer);controller.abort()}
  },[rawWallet])
  const [menuOpen, setMenuOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const logoutInProgress = useRef(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (!menuOpen) return

    function handlePointerDown(event: Event) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setMenuOpen(false)
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false)
    }
    document.addEventListener("focusin", handlePointerDown)
    document.addEventListener("pointerdown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("focusin", handlePointerDown)
      document.removeEventListener("pointerdown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!walletAddress) setMenuOpen(false)
  }, [walletAddress])

  function handleButtonClick() {
    if (logoutInProgress.current) return
    if (!walletAddress) {
      beforeConnect?.()
      void connectAndVerifyWallet()
      return
    }
    setMenuOpen((open) => !open)
  }

  async function handleMenuItem(item: MenuItem) {
    if (item.action === "logout") {
      if (logoutInProgress.current) return
      logoutInProgress.current = true
      setLoggingOut(true)
      try {
        await disconnectWallet()
        setMenuOpen(false)
      } catch {
        // Local proof is invalidated before the bridge disconnect. No layout message.
        setMenuOpen(false)
      } finally {
        logoutInProgress.current = false
        setLoggingOut(false)
      }
      return
    }
    if (item.path) {
      setMenuOpen(false)
      navigate(item.path)
    }
  }

  const shortAddress = walletAddress ? `${walletAddress.slice(0, 4)} ... ${walletAddress.slice(-5)}` : ""

  const walletLabel=domain?.address===rawWallet&&domain.name?domain.name:shortAddress
  const heading=<h2 className="account-section-title">{t("My Account","我的账户")}</h2>
  if(inline&&walletAddress)return <div data-account="ton">
    <div className="account-identity">
    <bdi dir="ltr">{walletLabel}</bdi>
    <small>{t("Connected TON wallet","已连接 TON 钱包")}</small>
    </div>
    {heading}
    <WalletNavigation inline loggingOut={loggingOut} onChoose={handleMenuItem}/>
  </div>
  return (
    <div ref={rootRef} className="account-anchor" data-account="ton"
      onKeyDown={walletAddress?event=>accountKeys(event,setMenuOpen):undefined}>
      {inline&&heading}
      <button
        type="button"
        onClick={handleButtonClick}
        disabled={loggingOut || (!walletAddress && (connecting || verifying))}
        aria-busy={connecting || verifying}
        aria-haspopup={walletAddress ? "menu" : undefined}
        aria-expanded={walletAddress ? menuOpen : undefined}
        aria-controls={walletAddress&&menuOpen?"wallet-account-menu":undefined}
        aria-label={walletAddress ? t("Wallet menu: ", "钱包菜单：") + walletLabel : t("Connect TON wallet", "连接 TON 钱包")}
        title={walletAddress || undefined}
        className={walletAddress ? connectedWallet : tonConnect}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 5.2h17L12 20.3 3.5 5.2Z" />
          <path d="M12 5.2v15.1" />
        </svg>
        {walletAddress ? (
          <bdi dir="ltr" className="max-w-[180px] truncate whitespace-nowrap text-[15px] font-semibold tracking-[-0.02em]">{walletLabel}</bdi>
        ) : (
          <span translate="no">{t("Connect TON","连接 TON")}</span>
        )}
        {walletAddress && <svg viewBox="0 0 20 20" aria-hidden="true" className={`h-4 w-4 shrink-0 fill-none stroke-current opacity-75 transition-transform duration-150 ${menuOpen ? "rotate-180" : ""}`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m4 7 6 6 6-6" />
        </svg>}
      </button>

      {walletAddress && menuOpen && (
        <WalletNavigation loggingOut={loggingOut} onChoose={handleMenuItem}/>
      )}
    </div>
  )
}
