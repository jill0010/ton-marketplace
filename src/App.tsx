import { lazy, Suspense, useEffect, type ReactNode } from "react"
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom"
import { THEME, TonConnectUIProvider } from "@tonconnect/ui-react"
import { Layout } from "./components/Layout"
import { AdminRoute } from "./components/AdminRoute"
import { TonConnectLanguageSync } from "./components/TonConnectLanguageSync"
import { RouteErrorBoundary } from "./components/RouteErrorBoundary"
import { LanguageProvider } from "./lib/language"
import { VerifiedTonWalletProvider } from "./hooks/useVerifiedTonWallet"

const FragmentCatalogPage = lazy(() => import("./pages/FragmentCatalogPage").then((module) => ({ default: module.FragmentCatalogPage })))
const AdsPage=lazy(()=>import("./pages/AdsPage").then(m=>({default:m.AdsPage})));
const AdsAdminPage=lazy(()=>import("./pages/AdsAdminPage").then(m=>({default:m.AdsAdminPage})));
const OffchainAdminPage=lazy(()=>import("./pages/OffchainAdminPage").then(m=>({default:m.OffchainAdminPage})));
const OffchainMarketPage=lazy(()=>import("./pages/OffchainMarketPage").then(m=>({default:m.OffchainMarketPage})));
const OffchainRecipientPage=lazy(()=>import("./pages/OffchainRecipientPage").then(m=>({default:m.OffchainRecipientPage})));
const OffchainOrdersPage=lazy(()=>import("./pages/OffchainOrdersPage").then(m=>({default:m.OffchainOrdersPage})));
const OffchainAssetsPage=lazy(()=>import("./pages/OffchainAssetsPage").then(m=>({default:m.OffchainAssetsPage})));
const TelegramLoginPage=lazy(()=>import("./pages/TelegramLoginPage").then(m=>({default:m.TelegramLoginPage})));
const MarketplaceInfoPage=lazy(()=>import("./pages/MarketplaceInfoPage").then(m=>({default:m.MarketplaceInfoPage})));
const InvitePage=lazy(()=>import("./pages/InvitePage").then(m=>({default:m.InvitePage})));
const HomePage = lazy(() => import("./pages/HomePage").then((module) => ({ default: module.HomePage })))
const AssetsPage = lazy(() => import("./pages/AssetsPage").then((module) => ({ default: module.AssetsPage })))
const PublishPage = lazy(() => import("./pages/PublishPage").then((module) => ({ default: module.PublishPage })))
const AuctionAdminPage = lazy(() => import("./pages/AuctionAdminPage").then(m=>({default:m.AuctionAdminPage})))
const AuctionPage = lazy(() => import("./pages/AuctionPage").then(m=>({default:m.AuctionPage})))
const MyBidsPage = lazy(() => import("./pages/MyBidsPage").then((module) => ({ default: module.MyBidsPage })))
const MyProfilePage = lazy(() => import("./pages/MyProfilePage").then((module) => ({ default: module.MyProfilePage })))
const ActiveSessionsPage = lazy(() => import("./pages/ActiveSessionsPage").then((module) => ({ default: module.ActiveSessionsPage })))
const ProductPage = lazy(() => import("./pages/ProductPage").then((module) => ({ default: module.ProductPage })))
const AdminCenterPage = lazy(() => import("./pages/AdminCenterPage").then(m=>({default:m.AdminCenterPage})))
const AdminDashboardPage = lazy(() => import("./pages/AdminDashboardPage").then(module => ({default:module.AdminDashboardPage})))
const ProductAdminPage = lazy(() => import("./pages/ProductAdminPage").then((module) => ({ default: module.ProductAdminPage })))
const ProductManagePage = lazy(() => import("./pages/ProductManagePage").then((module) => ({ default: module.ProductManagePage })))
const ManualProductOrdersAdminPage = lazy(() => import("./pages/ManualProductOrdersAdminPage").then((module) => ({ default: module.ManualProductOrdersAdminPage })))
const MarketplaceV3DiagnosticsPage = lazy(() => import("./pages/MarketplaceV3DiagnosticsPage").then((module) => ({ default: module.MarketplaceV3DiagnosticsPage })))
const MarketplaceEscrowAdminPage = lazy(() => import("./pages/MarketplaceEscrowAdminPage").then((module) => ({ default: module.MarketplaceEscrowAdminPage })))
const AdminLoginPage = lazy(() => import("./pages/AdminLoginPage").then((module) => ({ default: module.AdminLoginPage })))
const AdminResetPasswordPage = lazy(() => import("./pages/AdminResetPasswordPage").then((module) => ({ default: module.AdminResetPasswordPage })))
const PremiumHistoryPage = lazy(() => import("./pages/PremiumHistoryPage").then((module) => ({ default: module.PremiumHistoryPage })))
const PremiumPricingAdminPage = lazy(() => import("./pages/PremiumPricingAdminPage").then((module) => ({ default: module.PremiumPricingAdminPage})))
const PremiumOrdersAdminPage = lazy(() => import("./pages/PremiumOrdersAdminPage").then((module) => ({ default: module.PremiumOrdersAdminPage })))
const PremiumPage = lazy(() => import("./pages/PremiumPage").then((module) => ({ default: module.PremiumPage })))
const AdminWalletSettingsPage = lazy(() => import("./pages/AdminWalletSettingsPage").then((module) => ({ default: module.AdminWalletSettingsPage })))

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
  const adminEntry=/^\/admin(?:\/(?:tasks|login))?\/?$/.test(pathname);
  return adminEntry?<>{children}</>:<VerifiedTonWalletProvider>{children}</VerifiedTonWalletProvider>;
}

export default function App() {
  return (
    <LanguageProvider>
      <TonConnectUIProvider
        manifestUrl={window.location.origin === "https://freegment.com" ? "https://freegment.com/freegment-tonconnect-manifest.json" : "https://ton-marketplace-cvj.pages.dev/tonconnect-manifest.json"}
        language="en"
        uiPreferences={{
          theme: THEME.DARK,
          colorsSet: {
            [THEME.DARK]: {
              background: {
                primary: "#1a2026",
                secondary: "#242e38",
                segment: "#1a2026",
                tint: "#242e38",
                qr: "#ffffff",
              },
            },
          },
        }}
      >
        <TonConnectLanguageSync />
        <BrowserRouter>
          <WalletRouteScope>
          <Suspense
            fallback={
              <div className="flex min-h-svh items-center justify-center bg-[#0b0d12] px-4 text-sm text-zinc-400">
                Loading page…
              </div>
            }
          >
            <Routes>
              <Route path="/admin" element={<Navigate to="/admin/tasks" replace />} />
              <Route path="/admin/tasks" element={<RouteErrorBoundary><AdminCenterPage/></RouteErrorBoundary>} />
              <Route path="/admin/login" element={<AdminLoginPage />} />
              <Route path="/admin/reset-password" element={<AdminResetPasswordPage />} />

              <Route element={<Layout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/invite" element={<RouteErrorBoundary><InvitePage/></RouteErrorBoundary>}/>
                <Route path="/telegram-login" element={<RouteErrorBoundary><TelegramLoginPage/></RouteErrorBoundary>}/>
                <Route path="/ads" element={<RouteErrorBoundary><AdsPage/></RouteErrorBoundary>}/>
                {["/about","/terms","/privacy","/support"].map(path=><Route key={path} path={path} element={<MarketplaceInfoPage/>}/>)}
                <Route path="/top-auctions" element={<Navigate to="/" replace/>}/>
                <Route path="/auction/:id" element={<RouteErrorBoundary><AuctionPage/></RouteErrorBoundary>}/>
                <Route path="/channels" element={<RouteErrorBoundary><OffchainMarketPage/></RouteErrorBoundary>}/>
                <Route path="/channels/recipient/:orderId" element={<RouteErrorBoundary><OffchainRecipientPage/></RouteErrorBoundary>}/>
                <Route path="/channels/orders" element={<RouteErrorBoundary><OffchainOrdersPage/></RouteErrorBoundary>}/>
                <Route path="/channels/:chatId" element={<RouteErrorBoundary><OffchainMarketPage key="detail"/></RouteErrorBoundary>}/>
                <Route path="/offchain" element={<RouteErrorBoundary><OffchainAssetsPage/></RouteErrorBoundary>}/>
                <Route path="/assets" element={<RouteErrorBoundary><AssetsPage /></RouteErrorBoundary>} />
                <Route path="/profile" element={<RouteErrorBoundary><MyProfilePage /></RouteErrorBoundary>} />
                <Route path="/my-bids" element={<RouteErrorBoundary><MyBidsPage /></RouteErrorBoundary>} />
                <Route path="/active-sessions" element={<RouteErrorBoundary><ActiveSessionsPage /></RouteErrorBoundary>} />
                <Route path="/catalog" element={<Navigate to="/" replace />} />
                <Route path="/fragment-market" element={<FragmentCatalogPage />} />
                <Route path="/premium" element={<RouteErrorBoundary><PremiumPage /></RouteErrorBoundary>} />
                <Route path="/premium/history" element={<PremiumHistoryPage />} />
                <Route path="/product/:id" element={<ProductPage />} />
                <Route path="/publish" element={<RouteErrorBoundary><PublishPage /></RouteErrorBoundary>} />

              </Route>
              <Route element={<AdminRoute />}>
                  <Route path="/admin/auctions" element={<RouteErrorBoundary><AuctionAdminPage/></RouteErrorBoundary>}/>
                  <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
                  <Route path="/admin/ads" element={<AdsAdminPage/>}/>
                  <Route path="/admin/channels" element={<RouteErrorBoundary><OffchainAdminPage/></RouteErrorBoundary>}/>
                  <Route path="/admin/products" element={<ProductAdminPage />} />
                  <Route path="/admin/manage-products" element={<ProductManagePage />} />
                  <Route path="/admin/product-orders" element={<ManualProductOrdersAdminPage />} />
                  <Route path="/admin/marketplace-orders" element={<MarketplaceEscrowAdminPage />} />
                  <Route path="/admin/marketplace-v3-testnet" element={<MarketplaceV3DiagnosticsPage />} />
                  <Route path="/admin/premium-pricing" element={<PremiumPricingAdminPage />} />
                  <Route path="/admin/premium-orders" element={<PremiumOrdersAdminPage />} />
                  <Route path="/admin/wallet-settings" element={<AdminWalletSettingsPage />} />
              </Route>
            </Routes>
          </Suspense>
          </WalletRouteScope>
        </BrowserRouter>
      </TonConnectUIProvider>
    </LanguageProvider>
  )
}

