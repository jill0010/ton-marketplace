import { Link, Outlet, useLocation } from "react-router-dom"
import { useEffect, useRef } from "react"
import { AdsDisplayProvider, AdRail, OfficialNotice } from "./AdsDisplay"
import { ConnectTonButton } from "./ConnectTonButton"
import { telegramConnect, TelegramConnectIcon } from "./FragmentConnectStyle"
import { useLanguage } from "../lib/useLanguage"

export function Layout() {
  const { language, setLanguage, t } = useLanguage()
  const {pathname}=useLocation()
  const header=useRef<HTMLElement>(null)
  useEffect(()=>{const el=header.current;if(!el)return;const observer=new ResizeObserver(()=>document.documentElement.style.setProperty("--market-header-offset",(el.offsetHeight+12)+"px"));observer.observe(el);return()=>{observer.disconnect();document.documentElement.style.removeProperty("--market-header-offset")}},[])

  return (
    <AdsDisplayProvider><div className="flex min-h-svh flex-col bg-[#0b0d12] text-zinc-100">
      <header ref={header} className="sticky top-0 z-40 border-b border-white/10 bg-[#0b0d12]">
        <div className="mx-auto flex max-w-6xl min-w-0 flex-wrap items-center justify-between gap-3 px-4 py-4">
          <Link to="/" className="inline-flex items-center" aria-label="NFT MARKET">
            <span className="text-lg font-bold tracking-tight">NFT MARKET</span>
          </Link>

          <nav className="flex min-w-0 flex-wrap items-center gap-2">
            <Link to="/premium" className="px-2 py-2 text-sm">Telegram Premium</Link>
            <Link to="/ads" className="px-2 py-2 text-sm">Ads</Link>
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value as typeof language)}
              aria-label="Select language"
              className="h-9 max-w-full appearance-none rounded-lg border border-white/20 bg-[#151923] px-3 text-center [text-align-last:center] [&>option]:text-center text-sm font-medium text-zinc-100 outline-none transition-colors hover:border-white/35 hover:bg-[#1b2230] focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
            >
              <option value="en">English</option>
              <option value="ru">Русский</option>
              <option value="ja">日本語</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
              <option value="zh">简体中文</option>
              <option value="zh-TW">繁體中文</option>
              <option value="ar">العربية</option>
            </select>
            <Link to="/telegram-login" className={telegramConnect} translate="no">
              <TelegramConnectIcon />
              <span>Connect Telegram</span>
            </Link>

            <div className="flex items-center">
              <ConnectTonButton />
            </div>
          </nav>
        </div>
      </header>
      <OfficialNotice/>
      <div className="mx-auto w-full flex-1 px-4 py-8">
        {pathname==="/"?<div className="mx-auto grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4 min-[1200px]:grid-cols-[minmax(160px,1fr)_minmax(0,1152px)_minmax(160px,1fr)]"><div className="hidden min-w-0 min-[1200px]:block"><AdRail side="L"/></div><main className="mx-auto w-full min-w-0 max-w-6xl"><Outlet/></main><div className="hidden min-w-0 min-[1200px]:block"><AdRail side="R"/></div></div>:<main className="mx-auto w-full max-w-6xl"><Outlet/></main>}
      </div>

      <footer className="border-t border-white/10">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-zinc-400"><span>© {new Date().getFullYear()} NFT MARKET</span><div className="flex flex-wrap gap-4">{[["/top-auctions","Top Auctions","热门拍卖"],["/about","About","关于我们"],["/terms","Terms","服务条款"],["/privacy","Privacy","隐私政策"],["/support","Support","客服"]].map(([to,en,zh])=><Link key={to} to={to} className="hover:text-white">{t(en,zh)}</Link>)}</div></nav>
      </footer>
    </div></AdsDisplayProvider>
  )
}
