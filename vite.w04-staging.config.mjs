// Opt-in W04 management build only; the normal Vite config stays unchanged.
// No .env ingestion, copied public directory, production entry or deployment.
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import {defineConfig} from "vite";
import {resolve,relative,sep} from "node:path";
import {w04StagingTarget} from "./src/lib/w04-staging-target.mjs";

const base=import.meta.dirname;
const source=resolve(base,"src");
const allowed=new Set([
 "w04-staging-main.tsx","index.css","polyfills/buffer.ts",
 "components/RouteErrorBoundary.tsx","components/W04OfficialUploadEntry.tsx","components/NativeAdminMfa.tsx",
 "components/OfficialProductUploadPanel.tsx","lib/w04-staging-target.mjs","lib/language-context.ts","lib/route-chunk-recovery.ts",
 "lib/ads-mfa-controller.ts","lib/admin-session-recovery.ts","lib/admin-auth-coordination.mjs","lib/admin-native-scope.ts",
 "lib/w04OfficialProducts.ts","lib/w04OfficialIdentifier.ts",
]);
const flag=process.env.VITE_W04_OFFICIAL_UPLOAD_ENABLED??"false";
if(!["false","true"].includes(flag))throw Error("W04_STAGING_BUILD_HOLD");
const origin=flag==="true"?process.env.VITE_W04_ADMIN_ORIGIN:"";
const ref=flag==="true"?process.env.VITE_W04_TARGET_PROJECT_REF:"";
const url=flag==="true"?process.env.VITE_SUPABASE_URL:"";
const key=flag==="true"?process.env.VITE_SUPABASE_PUBLISHABLE_KEY:"";
if(flag==="true"&&!w04StagingTarget({enabled:flag,projectRef:ref,url,expectedOrigin:origin,origin,key}))throw Error("W04_STAGING_BUILD_HOLD");
/* The exact target is the only allowed non-local browser connection; OFF has
   no connect permission or embedded target/key even if inherited env exists. */
const policy=`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src ${flag==="true"?url:"'none'"}; base-uri 'none'; form-action 'none'; object-src 'none'`;
const headers=[
 "/*",
 "  Cache-Control: no-store",
 "  X-Content-Type-Options: nosniff",
 "  Referrer-Policy: no-referrer",
 "  X-Frame-Options: DENY",
 "  X-Robots-Tag: noindex, nofollow, noarchive",
 `  Content-Security-Policy: ${policy}; frame-ancestors 'none'`,
].join("\n")+"\n";
export default defineConfig(({command})=>{
 if(command!=="build")throw Error("W04_STAGING_BUILD_ONLY");
 return {
 root:resolve(base,"w04-staging"),envDir:false,envPrefix:[],
 publicDir:false,plugins:[react(),tailwindcss(),{
  name:"w04-staging-only-output",
  apply:"build",
  transformIndexHtml(){return [{tag:"meta",attrs:{"http-equiv":"Content-Security-Policy",content:policy},injectTo:"head-prepend"}]},
  generateBundle(_options,bundle){
   // Enforce reviewed local code closure, including dynamic chunks. Refuse
   // accidental imports from App, Mini App, old auth, wallet or catalog.
   for(const chunk of Object.values(bundle))if(chunk.type==="chunk"){
    for(const id of Object.keys(chunk.modules)){
     const path=id.split("?")[0];
     if(path.startsWith(source+sep)&&!allowed.has(relative(source,path).split(sep).join("/")))throw Error("W04_STAGING_UNREVIEWED_SOURCE "+relative(source,path));
     if(path.startsWith(base+sep)&&!path.startsWith(source+sep)&&!path.startsWith(resolve(base,"node_modules")+sep)&&![resolve(base,"w04-staging/index.html"),resolve(base,"w04-staging/style.css")].includes(path))throw Error("W04_STAGING_UNREVIEWED_LOCAL "+relative(base,path));
     if(/[/\\]node_modules[/\\]@tonconnect[/\\]/.test(path))throw Error("W04_STAGING_WALLET_SDK");
    }
   }
   this.emitFile({type:"asset",fileName:"_headers",source:headers});
   this.emitFile({type:"asset",fileName:"_redirects",source:"/admin/products /index.html 200\n"});
  }
 }],
 define:Object.fromEntries(Object.entries({
  VITE_W04_OFFICIAL_UPLOAD_ENABLED:flag,VITE_W04_TARGET_PROJECT_REF:ref,
  VITE_SUPABASE_URL:url,VITE_W04_ADMIN_ORIGIN:origin,VITE_SUPABASE_PUBLISHABLE_KEY:key,
 }).map(([k,v])=>["import.meta.env."+k,JSON.stringify(v)])),
 build:{outDir:resolve(base,"dist-w04-staging"),emptyOutDir:true,modulePreload:{polyfill:false},sourcemap:false},
 };
});
