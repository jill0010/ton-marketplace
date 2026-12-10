import {useEffect,useRef,useState} from "react";
import {Link,useLocation} from "react-router-dom";
import {anonymousSupabase} from "../lib/supabase";
import {call,notifyTelegramIdentityChanged,readExistingTelegramIdentity,telegramIdentityChanged,beginTelegramAuthorization,markTelegramPopup,telegramPopupChannel,type Identity} from "../lib/telegram-login";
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
 const popupCleanup=useRef<(()=>void)|null>(null);
 useEffect(()=>()=>{popupCleanup.current?.()},[]);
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
 function connect(){
  if(busy||popupCleanup.current)return;
  setBusy(true);setError("");
  // Open synchronously in the user click, before awaiting the network.
  const width=480,height=640,left=Math.max(0,window.screenX+(window.outerWidth-width)/2),top=Math.max(0,window.screenY+(window.outerHeight-height)/2);
  const popup=window.open("about:blank","_blank",`popup,width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)}`);
  if(!popup){setBusy(false);setError(t("Popup blocked. Open the login page below.","弹窗被浏览器拦截，请使用下方备用登录入口。"));return}
  let active=true,state="",checking=false,timer:number|undefined,channel:BroadcastChannel|undefined;
  function cleanup(){
   if(!active)return;active=false;
   if(timer!==undefined)window.clearInterval(timer);
   window.removeEventListener("message",onMessage);window.removeEventListener("focus",check);
   channel?.close();popupCleanup.current=null;
   try{if(!popup?.closed)popup?.close()}catch{/* isolated window */}
  }
  async function check(){
   if(!active||!state||checking)return;checking=true;
   try{const verified=await readExistingTelegramIdentity();if(active&&verified){cleanup();++generation.current;setIdentity(verified);setBusy(false);notifyTelegramIdentityChanged()}}
   catch{/* retry on next tick or message */}
   finally{checking=false}
  }
  function receive(value:unknown){
   if(!active||!state||!value||typeof value!=="object")return;
   const v=value as {type?:unknown;state?:unknown;success?:unknown};
   if(v.type!=="telegram-popup-result"||v.state!==state)return;
   // A message is a notification, never proof of identity.
   if(v.success===true)void check();
   else{cleanup();setBusy(false);setError(t("Login not completed. Try again.","登录未完成，请重试。"))}
  }
  function onMessage(e:MessageEvent){if(e.origin===window.location.origin&&e.source===popup)receive(e.data)}
  popupCleanup.current=cleanup;
  try{popup.document.title="Telegram Authorization";popup.document.body.textContent=t("Opening Telegram authorization…","正在打开 Telegram 官方授权…")}catch{/* browser-controlled window */}
  window.addEventListener("message",onMessage);
  window.addEventListener("focus",check);
  try{channel=new BroadcastChannel(telegramPopupChannel);channel.onmessage=e=>receive(e.data)}catch{/* status polling remains available */}
  void (async()=>{
   try{
    const target=await beginTelegramAuthorization();if(!active)return;
    state=target.searchParams.get("state")!;
    markTelegramPopup(popup,state);
    popup.location.replace(target.href);
    const deadline=Date.now()+5*60*1000;
    let closedChecks=0;
    timer=window.setInterval(()=>{
     if(Date.now()>=deadline){cleanup();setBusy(false);setError(t("Login expired. Try again.","登录超时，请重试。"));return}
     // COOP can sever the window reference; do not treat closed as definitive
     // cancellation before the authorization challenge expires.
     if(popup.closed)closedChecks++;else closedChecks=0;
     if(!popup.closed||closedChecks%3===1)void check();
    },2000);
   }catch{if(active){cleanup();setBusy(false);setError(t("Unable to open Telegram authorization. Use the login page below.","无法打开 Telegram 授权，请使用下方备用登录入口。"))}}
  })();
 }
 async function logout(){
  if(busy)return;
  setBusy(true);setError("");
  try{const result=await call({action:"logout"},true);if(!result.available)throw Error("Unavailable");++generation.current;setIdentity(null);setOpen(false);notifyTelegramIdentityChanged()}
  catch{setError(t("Logout not confirmed. Retry.","退出登录未确认，请重试。"))}
  finally{setBusy(false)}
 }
 if(!identity)return <div className="relative">
  <button type="button" disabled={busy} className={telegramConnect} onClick={connect} translate="no"><TelegramConnectIcon/><span>{busy?"Connecting…":"Connect Telegram"}</span></button>
  {(busy||error)&&<div className="absolute right-0 z-50 mt-2 w-64 space-y-2 rounded-lg border border-white/10 bg-[#2d3948] p-3 text-sm" role="status">
   {busy?<><p>{t("Complete authorization in the Telegram window.","请在 Telegram 弹窗内完成授权。")}</p><button type="button" className="text-sky-300" onClick={()=>{popupCleanup.current?.();setBusy(false);setError("")}}>{t("Cancel","取消")}</button></>:<><p className="text-amber-200">{error}</p><Link to="/telegram-login" className="text-sky-300">{t("Open login page","打开备用登录页面")}</Link></>}
  </div>}
 </div>;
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
