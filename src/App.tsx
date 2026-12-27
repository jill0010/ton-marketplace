import { lazy, Suspense, useState, useEffect, useLayoutEffect, type ReactNode } from "react"
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom"
import { THEME, TonConnectUIProvider } from "@tonconnect/ui-react"
import { supabase } from "./lib/supabase"
import { w04StagingTarget } from "./lib/w04-staging-target.mjs"
import type { StorefrontRead } from "./lib/storefront-reader"
import { Layout } from "./components/Layout"
import { AdminRoute } from "./components/AdminRoute"
import { AdminShellHost } from "./components/AdminShell"
import { TonConnectLanguageSync } from "./components/TonConnectLanguageSync"
import { RouteErrorBoundary } from "./components/RouteErrorBoundary"
import { loadRouteWithRecovery } from "./lib/route-chunk-recovery"
import { LanguageProvider } from "./lib/language"
import { LanguageContext, type LanguageContextValue } from "./lib/language-context"
import { useLanguage } from "./lib/useLanguage"
import { VerifiedTonWalletProvider } from "./hooks/useVerifiedTonWallet"

// Browser-specific runtime is kept outside the pure recovery helper so Deno
// regression tests do not depend on DOM-only Navigator types.
const loadRoute = <T,>(load:()=>Promise<T>) => loadRouteWithRecovery(load,{
  href:()=>window.location.href,storage:()=>window.sessionStorage,
  online:()=>window.navigator.onLine!==false,reload:()=>window.location.reload(),
});
const FragmentCatalogPage = lazy(() => loadRoute(() => import("./pages/FragmentCatalogPage")).then((module) => ({ default: module.FragmentCatalogPage })))
const AdsPage=lazy(()=>loadRoute(() => import("./pages/AdsPage")).then(m=>({default:m.AdsPage})));
const AdsAdminPage=lazy(()=>loadRoute(() => import("./pages/AdsAdminPage")).then(m=>({default:m.AdsAdminPage})));
const OffchainUploadAdminPage=lazy(()=>loadRoute(()=>import("./pages/OffchainUploadAdminPage")).then(m=>({default:m.OffchainUploadAdminPage})));
const OffchainAdminPage=lazy(()=>loadRoute(() => import("./pages/OffchainAdminPage")).then(m=>({default:m.OffchainAdminPage})));
const OffchainMarketPage=lazy(()=>loadRoute(() => import("./pages/OffchainMarketPage")).then(m=>({default:m.OffchainMarketPage})));
const OffchainRecipientPage=lazy(()=>loadRoute(() => import("./pages/OffchainRecipientPage")).then(m=>({default:m.OffchainRecipientPage})));
const OffchainIntentRecipientPage=lazy(()=>loadRoute(() => import("./pages/OffchainIntentRecipientPage")).then(m=>({default:m.OffchainIntentRecipientPage})));
const OffchainOrdersPage=lazy(()=>loadRoute(() => import("./pages/OffchainOrdersPage")).then(m=>({default:m.OffchainOrdersPage})));
const OffchainAssetsPage=lazy(()=>loadRoute(() => import("./pages/OffchainAssetsPage")).then(m=>({default:m.OffchainAssetsPage})));
const TelegramLoginPage=lazy(()=>loadRoute(() => import("./pages/TelegramLoginPage")).then(m=>({default:m.TelegramLoginPage})));
const MarketplaceInfoPage=lazy(()=>loadRoute(() => import("./pages/MarketplaceInfoPage")).then(m=>({default:m.MarketplaceInfoPage})));
const InvitePage=lazy(()=>loadRoute(() => import("./pages/InvitePage")).then(m=>({default:m.InvitePage})));
const HomePage = lazy(() => loadRoute(() => import("./pages/HomePage")).then((module) => ({ default: module.HomePage })))
const AssetsPage = lazy(() => loadRoute(() => import("./pages/AssetsPage")).then((module) => ({ default: module.AssetsPage })))
const PublishPage = lazy(() => loadRoute(() => import("./pages/PublishPage")).then((module) => ({ default: module.PublishPage })))
const AuctionAdminPage = lazy(() => loadRoute(() => import("./pages/AuctionAdminPage")).then(m=>({default:m.AuctionAdminPage})))
const AuctionPage = lazy(() => loadRoute(() => import("./pages/AuctionPage")).then(m=>({default:m.AuctionPage})))
const MyBidsPage = lazy(() => loadRoute(() => import("./pages/MyBidsPage")).then((module) => ({ default: module.MyBidsPage })))
const MyProfilePage = lazy(() => loadRoute(() => import("./pages/MyProfilePage")).then((module) => ({ default: module.MyProfilePage })))
const ActiveSessionsPage = lazy(() => loadRoute(() => import("./pages/ActiveSessionsPage")).then((module) => ({ default: module.ActiveSessionsPage })))
const ProductPage = lazy(() => loadRoute(() => import("./pages/ProductPage")).then((module) => ({ default: module.ProductPage })))
const UsernameProductPage = lazy(() => loadRoute(() => import("./pages/ProductPage")).then(module=>({default:module.UsernameProductPage})))
const AdminCenterPage = lazy(() => loadRoute(() => import("./pages/AdminCenterPage")).then(m=>({default:m.AdminCenterPage})))
const AdminDashboardPage = lazy(() => loadRoute(() => import("./pages/AdminDashboardPage")).then(module => ({default:module.AdminDashboardPage})))
const ProductAdminPage = lazy(() => loadRoute(() => import("./pages/ProductAdminPage")).then((module) => ({ default: module.ProductAdminPage })))
const ProductManagePage = lazy(() => loadRoute(() => import("./pages/ProductManagePage")).then((module) => ({ default: module.ProductManagePage })))
const ManualProductOrdersAdminPage = lazy(() => loadRoute(() => import("./pages/ManualProductOrdersAdminPage")).then((module) => ({ default: module.ManualProductOrdersAdminPage })))
const MarketplaceV3DiagnosticsPage = lazy(() => loadRoute(() => import("./pages/MarketplaceV3DiagnosticsPage")).then((module) => ({ default: module.MarketplaceV3DiagnosticsPage })))
const MarketplaceEscrowAdminPage = lazy(() => loadRoute(() => import("./pages/MarketplaceEscrowAdminPage")).then((module) => ({ default: module.MarketplaceEscrowAdminPage })))
const AdminLoginPage = lazy(() => loadRoute(() => import("./pages/AdminLoginPage")).then((module) => ({ default: module.AdminLoginPage })))
const AdminResetPasswordPage = lazy(() => loadRoute(() => import("./pages/AdminResetPasswordPage")).then((module) => ({ default: module.AdminResetPasswordPage })))
const PremiumHistoryPage = lazy(() => loadRoute(() => import("./pages/PremiumHistoryPage")).then((module) => ({ default: module.PremiumHistoryPage })))
const PremiumPricingAdminPage = lazy(() => loadRoute(() => import("./pages/PremiumPricingAdminPage")).then((module) => ({ default: module.PremiumPricingAdminPage})))
const PremiumOrdersAdminPage = lazy(() => loadRoute(() => import("./pages/PremiumOrdersAdminPage")).then((module) => ({ default: module.PremiumOrdersAdminPage })))
const PremiumPage = lazy(() => loadRoute(() => import("./pages/PremiumPage")).then((module) => ({ default: module.PremiumPage })))
const AdminWalletSettingsPage = lazy(() => loadRoute(() => import("./pages/AdminWalletSettingsPage")).then((module) => ({ default: module.AdminWalletSettingsPage })))

// The public wallet proof listener must not run during passwordless admin login.
function WalletRouteScope({children}:{children:ReactNode}){
  const {pathname,search,hash}=useLocation();
  // Canonicalize human-facing admin navigation, without carrying credentials
  // across origins or interrupting an existing legacy recovery callback.
  const params=new URLSearchParams(search);
  const authCallback=pathname==="/admin/reset-password"||params.get("recovery")==="1"||["code","token","token_hash","access_token","refresh_token","error","error_description"].some(k=>params.has(k))||hash.length>1;
  const canonicalAdmin=window.location.origin==="https://ton-marketplace-cvj.pages.dev"&&/^\/admin(?:\/|$)/.test(pathname)&&!authCallback;
  const canonicalUrl="https://freegment.com"+pathname;
  useEffect(()=>{if(canonicalAdmin)window.location.replace(canonicalUrl)},[canonicalAdmin,canonicalUrl]);
  if(canonicalAdmin)return <main className="flex min-h-svh items-center justify-center bg-[#0b0d12] p-4 text-zinc-100"><a className="text-sky-400 underline" href={canonicalUrl}>前往 Freegment 正式管理员后台</a></main>;
  const adminEntry=/^\/admin(?:\/|$)/.test(pathname);
  return adminEntry?<>{children}</>:<VerifiedTonWalletProvider>{children}</VerifiedTonWalletProvider>;
}

// The public preference is never overwritten by entering Admin Center.
const ADMIN_LANGUAGE:LanguageContextValue={language:"zh",setLanguage:()=>{},t:(_english,chinese)=>chinese};
function RouteLanguageScope({children}:{children:ReactNode}){
 const {pathname}=useLocation(),{language}=useLanguage();
 const admin=/^\/admin(?:\/|$)/.test(pathname),active=admin?"zh":language;
 useLayoutEffect(()=>{
  document.documentElement.lang=active==="zh"?"zh-CN":active;
  document.documentElement.dir=active==="ar"?"rtl":"ltr";
 },[active]);
 return admin?<LanguageContext.Provider value={ADMIN_LANGUAGE}>{children}</LanguageContext.Provider>:<>{children}</>;
}
function RouteLoading(){
 const {t}=useLanguage();
 return <div role="status" className="flex min-h-svh items-center justify-center bg-[#0b0d12] px-4 text-sm text-zinc-400">{t("Loading page…","正在加载页面……")}</div>;
}
// Never opt in by URL. An invalid target or lost session has no legacy fallback.
const restricted=import.meta.env.MODE==="w08-staging"
const closed:StorefrontRead=async()=>({action:"hold"})
function ReviewRoutes(){
  const [read,setRead]=useState<StorefrontRead>(()=>closed)
  useEffect(()=>{
    const target=w04StagingTarget({enabled:import.meta.env.VITE_W08_REVIEW_ENABLED,
      projectRef:import.meta.env.VITE_W04_TARGET_PROJECT_REF,url:import.meta.env.VITE_SUPABASE_URL,
      origin:location.origin,expectedOrigin:import.meta.env.VITE_W08_REVIEW_ORIGIN,
      key:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY})
    if(!target)return
    let active=true,scope=0
    const {data}=supabase.auth.onAuthStateChange((_event,session)=>{
      const generation=++scope
      const token=session?.access_token
      const current:StorefrontRead=async request=>{
        if(!active||generation!==scope||!token||!session?.expires_at||session.expires_at*1000<=Date.now()||
          (request.action!=="catalog"&&request.action!=="detail"))return {action:"hold"}
        const response=await fetch(target.url+"/functions/v1/w08-storefront-read",{
          method:"POST",credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",
          headers:{apikey:target.key,authorization:"Bearer "+token,"content-type":"application/json"},
          signal:AbortSignal.timeout(10000),body:JSON.stringify(request)})
        const result=response.ok?await response.json():null
        if(!active||generation!==scope||result?.action!==request.action||
            !Number.isSafeInteger(result.eligibleUntil))return {action:"hold"}
        // The proof deadline and local session deadline are independent.
        const until=Math.min(result.eligibleUntil,session.expires_at)
        if(until*1000<=Date.now())return {action:"hold"}
        return {...result,eligibleUntil:until}
      }
      if(active)setRead(()=>token?current:closed)
    })
    return ()=>{active=false;data.subscription.unsubscribe()}
  },[])
  return <Routes>
    <Route element={<Layout/>}>
      <Route path="/" element={<HomePage read={read}/>}/>
      <Route path="/channels/:chatId" element={<OffchainMarketPage read={read}/>}/>
    </Route>
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes>
}

export default function App() {
  return (
    <LanguageProvider>
      <TonConnectUIProvider
        restoreConnection={restricted?false:undefined}
        manifestUrl={window.location.origin === "https://freegment.com" ? "https://freegment.com/freegment-tonconnect-manifest.json" : "https://ton-marketplace-cvj.pages.dev/tonconnect-manifest.json"}
        language="en"
        uiPreferences={{theme: THEME.DARK, isCompact: true}}
      >
        <BrowserRouter>
          <RouteLanguageScope>
          <TonConnectLanguageSync />
          <WalletRouteScope>
          <Suspense
            fallback={<RouteLoading/>}
          >
            {restricted?<ReviewRoutes/>:<Routes>
              <Route path="/admin" element={<Navigate to="/admin/tasks" replace />} />

              <Route path="/admin/login" element={<AdminLoginPage />} />
              <Route path="/admin/reset-password" element={<AdminResetPasswordPage />} />
              {import.meta.env.VITE_W04_UNIFIED_ADMIN_ENABLED!=="true"&&import.meta.env.VITE_W04_OFFICIAL_UPLOAD_ENABLED==="true"&&<Route path="/admin/products" element={<RouteErrorBoundary><ProductAdminPage/></RouteErrorBoundary>} />}

              <Route element={<Layout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/invite" element={<RouteErrorBoundary><InvitePage/></RouteErrorBoundary>}/>
                <Route path="/telegram-login" element={<RouteErrorBoundary><TelegramLoginPage/></RouteErrorBoundary>}/>
                <Route path="/ads" element={<RouteErrorBoundary><AdsPage/></RouteErrorBoundary>}/>
                {["/about","/terms","/privacy","/support"].map(path=><Route key={path} path={path} element={<MarketplaceInfoPage/>}/>)}
                <Route path="/top-auctions" element={<Navigate to="/" replace/>}/>
                <Route path="/auction/:id" element={<RouteErrorBoundary><AuctionPage/></RouteErrorBoundary>}/>
                <Route path="/channels" element={<Navigate to="/?category=offchain" replace/>}/>
                <Route path="/channels/recipient/:orderId" element={<RouteErrorBoundary><OffchainRecipientPage/></RouteErrorBoundary>}/>
                <Route path="/channels/intent-recipient" element={<RouteErrorBoundary><OffchainIntentRecipientPage/></RouteErrorBoundary>}/>
                <Route path="/channels/orders" element={<RouteErrorBoundary><OffchainOrdersPage/></RouteErrorBoundary>}/>
                <Route path="/channels/manual/:manualUsername" element={<RouteErrorBoundary><OffchainMarketPage key="manual-detail"/></RouteErrorBoundary>}/>
                <Route path="/channels/:chatId" element={<RouteErrorBoundary><OffchainMarketPage key="detail"/></RouteErrorBoundary>}/>
                <Route path="/offchain" element={<RouteErrorBoundary><OffchainAssetsPage/></RouteErrorBoundary>}/>
                <Route path="/my-usernames" element={<Navigate to="/offchain" replace/>}/>
                <Route path="/assets" element={<RouteErrorBoundary><AssetsPage /></RouteErrorBoundary>} />
                <Route path="/profile" element={<RouteErrorBoundary><MyProfilePage /></RouteErrorBoundary>} />
                <Route path="/my-bids" element={<RouteErrorBoundary><MyBidsPage /></RouteErrorBoundary>} />
                <Route path="/active-sessions" element={<RouteErrorBoundary><ActiveSessionsPage /></RouteErrorBoundary>} />
                <Route path="/catalog" element={<Navigate to="/" replace />} />
                <Route path="/fragment-market" element={<FragmentCatalogPage />} />
                <Route path="/premium" element={<RouteErrorBoundary><PremiumPage /></RouteErrorBoundary>} />
                <Route path="/premium/history" element={<PremiumHistoryPage />} />
                <Route path="/product/:id" element={<ProductPage />} />
                <Route path="/username/:username" element={<RouteErrorBoundary><UsernameProductPage/></RouteErrorBoundary>} />
                <Route path="/publish" element={<RouteErrorBoundary><PublishPage /></RouteErrorBoundary>} />

              </Route>
              <Route element={<AdminShellHost/>}>
              <Route path="/admin/tasks" element={<RouteErrorBoundary><AdminCenterPage/></RouteErrorBoundary>} />
              <Route element={<AdminRoute />}>
                  <Route path="/admin/auctions" element={<RouteErrorBoundary><AuctionAdminPage/></RouteErrorBoundary>}/>
                  <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
                  <Route path="/admin/ads" element={<AdsAdminPage/>}/>
                  <Route path="/admin/channels" element={<RouteErrorBoundary><OffchainAdminPage/></RouteErrorBoundary>}/>
                  <Route path="/admin/offchain-upload" element={<RouteErrorBoundary><OffchainUploadAdminPage/></RouteErrorBoundary>}/>
                  {(import.meta.env.VITE_W04_UNIFIED_ADMIN_ENABLED==="true"||import.meta.env.VITE_W04_OFFICIAL_UPLOAD_ENABLED!=="true")&&<Route path="/admin/products" element={<ProductAdminPage />} />}
                  <Route path="/admin/manage-products" element={<ProductManagePage />} />
                  <Route path="/admin/product-orders" element={<ManualProductOrdersAdminPage />} />
                  <Route path="/admin/marketplace-orders" element={<MarketplaceEscrowAdminPage />} />
                  <Route path="/admin/marketplace-v3-testnet" element={<MarketplaceV3DiagnosticsPage />} />
                  <Route path="/admin/premium-pricing" element={<PremiumPricingAdminPage />} />
                  <Route path="/admin/premium-orders" element={<PremiumOrdersAdminPage />} />
                  <Route path="/admin/wallet-settings" element={<AdminWalletSettingsPage />} />
              </Route>
              </Route>
            </Routes>}
          </Suspense>
          </WalletRouteScope>
          </RouteLanguageScope>
        </BrowserRouter>
      </TonConnectUIProvider>
    </LanguageProvider>
  )
}

