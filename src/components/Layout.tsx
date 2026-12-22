import { Link, Outlet, useLocation } from "react-router-dom"
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { AnimatedBrand } from "./AnimatedBrand"
import { AdsDisplayProvider, AdRail, MobileAdBanner, OfficialNotice } from "./AdsDisplay"
import { ConnectTonButton } from "./ConnectTonButton"
import { ConnectTelegramButton } from "./ConnectTelegramButton"
import { useLanguage } from "../lib/useLanguage"
import {NAV_ITEMS,SPACING,usePublishedLayout} from "../lib/public-layout"

import "./market-mobile.css"

const phoneQuery="(max-width: 767px)"
function watchPhone(update:()=>void){
  const media=window.matchMedia(phoneQuery)
  media.addEventListener("change",update)
  return ()=>media.removeEventListener("change",update)
}
function onPhone(){return window.matchMedia(phoneQuery).matches}

// Keep the three links centered, shifting only as far as the brand requires.
// Measure translated text at its natural size so long labels also fit narrow screens.
function PhonePrimary({items}:{items:{to:string;en:string;zh:string}[]}){
  const {t}=useLanguage()
  const nav=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const links=nav.current
    const row=links?.parentElement
    const brand=links?.previousElementSibling
    const menu=links?.nextElementSibling
    if(!links||!row||!brand||!menu)return
    const fit=()=>{
      const rect=row.getBoundingClientRect()
      const left=brand.getBoundingClientRect().right-rect.left+8
      const right=menu.getBoundingClientRect().left-rect.left
      const scale=Math.max(0,Math.min(1,(right-left)/links.offsetWidth))
      const width=scale*links.offsetWidth
      links.style.left=Math.max(left,Math.min((rect.width-width)/2,right-width))+"px"
      links.style.transform="scale("+scale+")"
    }
    const observer=new ResizeObserver(fit)
    for(const element of [row,brand,links,menu])observer.observe(element)
    fit()
    return ()=>observer.disconnect()
  },[])
  return <nav className="phone-primary" ref={nav}>
    {items.map(item=><Link key={item.to} to={item.to}>{t(item.en,item.zh)}</Link>)}
  </nav>
}

const platformLinks=[
  {...NAV_ITEMS.about,icon:<><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6M12 7v.4"/></>},
  {...NAV_ITEMS.terms,icon:<path d="M6 2.5h12a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM8 8l2 2 4-4M8 14h8m-8 3h6"/>},
  {...NAV_ITEMS.privacy,en:"Privacy Policy",zh:"隐私政策",icon:<path d="M12 2 3.5 5v6c0 5 3.8 8.5 8.5 11 4.7-2.5 8.5-6 8.5-11V5ZM8 11.5l3 3 5-6"/>}
]

export function Layout({marketReview=false}:{marketReview?:boolean}={}) {
  const { language, setLanguage, t } = useLanguage()
  const {pathname,search,key}=useLocation()
  const phone=useSyncExternalStore(watchPhone,onPhone,()=>false)
  const drawer=useRef<HTMLDialogElement>(null)
  const mobile=marketReview&&phone
  const closeDrawer=()=>drawer.current?.close()
  useEffect(()=>{drawer.current?.close()},[key])
  const inviteCode=new URLSearchParams(search).get("ref")??""
  const config=usePublishedLayout()
  const spacing=SPACING[config.density]
  const showAds=pathname==="/"||pathname==="/channels"||pathname==="/premium"||pathname==="/fragment-market"||/^\/(product|auction|username|channels)\/[^/]+$/.test(pathname)
  const header=useRef<HTMLElement>(null)
  useEffect(()=>{const el=header.current;if(!el)return;const observer=new ResizeObserver(()=>document.documentElement.style.setProperty("--market-header-offset",(el.offsetHeight+12)+"px"));observer.observe(el);return()=>{observer.disconnect();document.documentElement.style.removeProperty("--market-header-offset")}},[])

  const languageMenu=(<select
              value={language}
              onChange={(event) => setLanguage(event.target.value as typeof language)}
              aria-label={t("Select language","选择语言")}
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
            </select>)
  const home={to:"/",en:"Home",zh:"首页"}
  const primary=[home,NAV_ITEMS.premium,NAV_ITEMS.ads]
  const tagline=pathname!=="/ads"&&config.brand_line&&<span>{t("Your Assets. Your Freedom.","你的资产，你的自由。")}</span>
  return (
    <AdsDisplayProvider><div data-compact-market={mobile||undefined} className="flex min-h-svh flex-col bg-[#0b0d12] text-zinc-100">
      <header ref={header} className="sticky top-0 z-40 border-b border-white/10 bg-[#212930]">
        <div className={"mx-auto flex w-full min-w-0 flex-wrap items-center justify-between gap-3 px-4 "+spacing.header+
          (marketReview?" min-[1240px]:grid min-[1240px]:grid-cols-[1fr_auto_1fr]":"")}>
          <AnimatedBrand />
          {mobile?<>
            <PhonePrimary items={primary}/>
            <button type="button" className="account-open" aria-haspopup="dialog" aria-label={t("Account menu","账户菜单")}
              onClick={()=>drawer.current?.showModal()}>
              <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 5h18M3 12h18M3 19h18"/></svg>
            </button>
            <dialog ref={drawer} className="account-drawer" aria-label={t("Account menu","账户菜单")}
              onClick={event=>{if(event.target===event.currentTarget)closeDrawer()}}>
              <div className="drawer-scroll">
                <button type="button" className="account-close" aria-label={t("Close","关闭")} onClick={closeDrawer}>
                  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeWidth="2"><path d="M4 4l16 16M20 4 4 20"/></svg>
                </button>
                <div className="drawer-content">
                  <ConnectTonButton inline beforeConnect={closeDrawer}/>
                  <nav className="drawer-platform" aria-labelledby="platform-label">
                    <h2 id="platform-label">{t("Platform","平台")}</h2>
                    {platformLinks.map(item=><Link key={item.to} to={item.to}>
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                        strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6">{item.icon}</svg>
                      {t(item.en,item.zh)}
                    </Link>)}
                    {languageMenu}
                  </nav>
                </div>
                <p className="drawer-hint">{t("Connect TON to view assets and orders. Connect Telegram to manage usernames.","连接 TON 查看资产和订单，连接 Telegram 管理用户名。")}</p>
                <div className="drawer-telegram"><ConnectTelegramButton/></div>
              </div>
            </dialog>
          </>:<>
          {marketReview&&<nav className="flex w-full min-w-0 flex-wrap items-center justify-center gap-2 min-[1240px]:w-auto">
            {primary.map(item=><Link key={item.to} to={item.to} className="px-2 py-2 text-sm">{t(item.en,item.zh)}</Link>)}
          </nav>}
          <nav className={"flex min-w-0 flex-wrap items-center gap-2"+(marketReview?" min-[1240px]:justify-end":"")}>
            {!marketReview&&config.header.filter(id=>id!=="channels").map(id=>{const item=NAV_ITEMS[id];return <Link key={id} to={item.to} className="px-2 py-2 text-sm">{t(item.en,item.zh)}</Link>})}
            {languageMenu}
            <ConnectTelegramButton />

            <div className="flex items-center">
              <ConnectTonButton />
            </div>
          </nav>
          </>}
        </div>
      </header>
      <OfficialNotice/>
      {pathname!=="/invite"&&/^[a-f0-9]{32}$/.test(inviteCode)&&<div className="mx-auto w-full max-w-6xl px-4 py-2 text-sm"><Link className="text-sky-300" to={"/invite?ref="+inviteCode}>{t("Review invitation","查看邀请")}</Link></div>}
      <div className={"mx-auto w-full flex-1 px-4 "+spacing.body}>
        {showAds?<div dir="ltr" className="mx-auto grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4 min-[1200px]:grid-cols-[minmax(160px,1fr)_minmax(0,1152px)_minmax(160px,1fr)]"><div dir={language==="ar"?"rtl":"ltr"} className="hidden min-w-0 min-[1200px]:block"><AdRail side="L"/></div><main dir={language==="ar"?"rtl":"ltr"} className="public-business-content mx-auto w-full min-w-0 max-w-6xl"><Outlet/></main><div dir={language==="ar"?"rtl":"ltr"} className="hidden min-w-0 min-[1200px]:block"><AdRail side="R"/></div></div>:<main className="public-business-content mx-auto w-full min-w-0 max-w-6xl"><Outlet/></main>}
      </div>

      <footer className="border-t border-white/10">
        <div className={"mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 text-xs text-zinc-400 "+spacing.footer}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link to="/" className="font-bold tracking-wide text-zinc-200">FREEGMENT</Link>
            {marketReview&&tagline}
            <span>© {new Date().getFullYear()} Freegment.</span>
          </div>
          <nav className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            {config.footer.map(id=>{const item=marketReview&&id==="auctions"?home:NAV_ITEMS[id];return <Link key={id} to={item.to} className="hover:text-white">{t(item.en,item.zh)}</Link>})}
            <Link to="/invite" className="hover:text-white">{t("Invite & Earn","邀请推广")}</Link>
            {!marketReview&&tagline}
          </nav>
        </div>
      </footer>
      {showAds&&<MobileAdBanner/>}
    </div></AdsDisplayProvider>
  )
}
