// Dedicated build entry: never import App, legacy admin or the wallet provider.
import "./polyfills/buffer";
import {StrictMode,lazy,Suspense} from "react";
import {createRoot} from "react-dom/client";
import {RouteErrorBoundary} from "./components/RouteErrorBoundary";
import {w04StagingTarget} from "./lib/w04-staging-target.mjs";

const hold=<main role="status" className="p-6">W04 HOLD — 官方商品管理尚未授权此环境。</main>;
const root=createRoot(document.getElementById("root")!);
const route=window.location.pathname==="/admin/products"&&!window.location.search&&!window.location.hash&&window.isSecureContext&&window.top===window.self;
const target=import.meta.env.VITE_W04_OFFICIAL_UPLOAD_ENABLED==="true"&&route&&w04StagingTarget({
 enabled:import.meta.env.VITE_W04_OFFICIAL_UPLOAD_ENABLED,projectRef:import.meta.env.VITE_W04_TARGET_PROJECT_REF,
 url:import.meta.env.VITE_SUPABASE_URL,expectedOrigin:import.meta.env.VITE_W04_ADMIN_ORIGIN,origin:window.location.origin,
 key:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
});
if(!target)root.render(hold);
else {
 const Products=lazy(()=>import("./components/W04OfficialUploadEntry").then(m=>({default:m.W04OfficialUploadEntry})));
 root.render(<StrictMode><RouteErrorBoundary admin><Suspense fallback={hold}><Products/></Suspense></RouteErrorBoundary></StrictMode>);
}
