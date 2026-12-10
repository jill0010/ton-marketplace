import {useEffect,useRef,useState} from "react";
import {Link,useLocation} from "react-router-dom";
import {anonymousSupabase} from "../lib/supabase";
import {call,notifyTelegramIdentityChanged,readExistingTelegramIdentity,telegramIdentityChanged,type Identity} from "../lib/telegram-login";
import {useLanguage} from "../lib/useLanguage";
import {telegramConnect,TelegramConnectIcon} from "./FragmentConnectStyle";

function TelegramAvatar({identity}:{identity:Identity}){
 const [failed,setFailed]=useState(false);
 const source=identity.picture_data||identity.picture_url||"";
 useEffect(()=>{setFailed(false)},[source]);
 let safe=source.length<=87407&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(source);
 if(!safe)try{const u=new URL(source);safe=u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&((/^cdn[0-9]*\.(?:telesco\.pe|telegram-cdn\.org)$/.test(u.hostname)&&u.pathname.startsWith("/file/"))||(u.hostname==="t.me"&&/^\/i\/userpic\/[0-9]{1,4}\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(u.pathname)&&!u.search))&&!u.hash&&source.length<=2048}catch{/* no photo */}
 return <span className="telegram-account-avatar" aria-hidden="true">{safe&&!failed?<img src={source} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>:<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 22v-2a8 8 0 0 1 16 0v2Z"/></svg>}</span>;
}
export function ConnectTelegramButton(){
 const {t}=useLanguage();
 const {pathname}=useLocation();
 const [identity,setIdentity]=useState<Identity|null>(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const root=useRef<HTMLDivElement>(null);
 const generation=useRef(0);
 useEffect(()=>{
  let active=true,scheduled:number|undefined;
  const refresh=()=>{
   const request=++generation.current;
   void readExistingTelegramIdentity().then(value=>{if(active&&request===generation.current)setIdentity(value)}).catch(()=>{if(active&&request===generation.current)setIdentity(null)});
  };
  const sessionChanged=()=>{++generation.current;setIdentity(null);if(scheduled!==undefined)window.clearTimeout(scheduled);scheduled=window.setTimeout(refresh,0)};
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange((event)=>{if(event==="SIGNED_OUT"||event==="SIGNED_IN"||event==="TOKEN_REFRESHED")sessionChanged()});
  refresh();
  window.addEventListener(telegramIdentityChanged,refresh);
  window.addEventListener("focus",refresh);
  return()=>{active=false;++generation.current;subscription.unsubscribe();if(scheduled!==undefined)window.clearTimeout(scheduled);window.removeEventListener(telegramIdentityChanged,refresh);window.removeEventListener("focus",refresh)};
 },[pathname]);
 useEffect(()=>{if(!identity){setOpen(false);return}const ms=Date.parse(identity.expires_at)-Date.now();const timer=window.setTimeout(()=>{++generation.current;setIdentity(null)},Math.max(0,ms));return()=>window.clearTimeout(timer)},[identity]);
 useEffect(()=>{setOpen(false);setError("")},[pathname]);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))setOpen(false)};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setOpen(false)};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",key);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",key)}},[open]);
 async function logout(){
  if(busy)return;
  setBusy(true);setError("");
  try{const result=await call({action:"logout"},true);if(!result.available)throw Error("Unavailable");++generation.current;setIdentity(null);setOpen(false);notifyTelegramIdentityChanged()}
  catch{setError(t("Logout not confirmed. Retry.","退出登录未确认，请重试。"))}
  finally{setBusy(false)}
 }
 if(!identity)return <Link to="/telegram-login" className={telegramConnect} translate="no"><TelegramConnectIcon/><span>Connect Telegram</span></Link>;
 const label=identity.display_name?.trim()||(identity.username?"@"+identity.username:"Telegram");
 return <div className="relative" ref={root}>
  <button type="button" className={telegramConnect+" telegram-account-trigger"} aria-expanded={open} aria-controls="telegram-account-menu" onClick={()=>{setError("");setOpen(v=>!v)}}>
   <TelegramAvatar key={identity.telegram_id} identity={identity}/><span className="telegram-account-label" title={label} translate="no">{label}</span><svg viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 fill-none stroke-current transition-transform ${open?"rotate-180":""}`} aria-hidden="true" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 7 6 6 6-6"/></svg>
  </button>
  {open&&<div id="telegram-account-menu" className="absolute right-0 z-50 mt-2 w-56 rounded-lg border border-white/10 bg-[#2d3948] p-1.5 shadow-xl">
   <Link to="/telegram-login" onClick={()=>setOpen(false)} className="block rounded px-3 py-3 text-sm text-white hover:bg-white/10">{t("Telegram profile","Telegram 个人资料")}</Link>
   <button type="button" disabled={busy} onClick={()=>void logout()} className="w-full rounded px-3 py-3 text-left text-sm text-white hover:bg-white/10 disabled:opacity-60">{t("Log out of Telegram","退出 Telegram 登录")}</button>
   {error&&<p role="alert" className="px-3 py-2 text-xs text-red-200">{error}</p>}
  </div>}
 </div>;
}
