import {useEffect,useRef,useState} from "react";
import type {ReactNode} from "react"
import {accountKeys,WalletNavigation,type MenuItem} from "./WalletNavigation"
import {Link,useLocation,useNavigate} from "react-router-dom";
import {anonymousSupabase} from "../lib/supabase";
import {telegramIdentityAction,notifyTelegramIdentityChanged,readExistingTelegramIdentity,telegramIdentityChanged,beginTelegramAuthorization,markTelegramPopup,telegramPopupChannel,failureCode,type Identity} from "../lib/telegram-login";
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
export function ConnectTelegramButton({inline=false,children}:{inline?:boolean;children?:ReactNode}={}){
 const navigate=useNavigate();
 const {t}=useLanguage();
 const {pathname}=useLocation();
 const [identity,setIdentity]=useState<Identity|null>(null),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const root=useRef<HTMLDivElement>(null);
 const generation=useRef(0);
 const actor=useRef<string|null>(null);
 const popupCleanup=useRef<(()=>void)|null>(null);
 // Keep an unused, short-lived authorization URL in memory only, so an
 // immediate reopen does not needlessly create another server challenge.
 const recentAuthorization=useRef<{url:URL;until:number}|null>(null);
 useEffect(()=>()=>{popupCleanup.current?.()},[]);
 useEffect(()=>{
  let active=true,scheduled:number|undefined;
  const refresh=()=>{
   const request=++generation.current;
   void readExistingTelegramIdentity().then(value=>{if(active&&request===generation.current)setIdentity(value)}).catch(()=>{
    // A temporary transport failure is not a confirmed Telegram logout.
    // Preserve only the current unexpired display; server actions still verify identity.
    if(active&&request===generation.current)setIdentity(previous=>previous&&Date.parse(previous.expires_at)>Date.now()?previous:null);
   });
  };
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange((event,session)=>{
   if(!["INITIAL_SESSION","SIGNED_OUT","SIGNED_IN","TOKEN_REFRESHED"].includes(event))return;
   const next=session?.user.is_anonymous?session.user.id:null;
   const changed=actor.current!==next||event==="SIGNED_OUT";
   actor.current=next;
   ++generation.current;
   if(changed){recentAuthorization.current=null;setIdentity(null);setOpen(false)}
   if(scheduled!==undefined)window.clearTimeout(scheduled);
   if(next)scheduled=window.setTimeout(refresh,0);
  });
  refresh();
  window.addEventListener(telegramIdentityChanged,refresh);
  window.addEventListener("focus",refresh);
  return()=>{active=false;++generation.current;subscription.unsubscribe();if(scheduled!==undefined)window.clearTimeout(scheduled);window.removeEventListener(telegramIdentityChanged,refresh);window.removeEventListener("focus",refresh)};
 },[pathname]);
 useEffect(()=>{if(!identity){setOpen(false);return}recentAuthorization.current=null;const ms=Date.parse(identity.expires_at)-Date.now();const timer=window.setTimeout(()=>{++generation.current;setIdentity(null)},Math.max(0,ms));return()=>window.clearTimeout(timer)},[identity]);
 useEffect(()=>{setOpen(false);setError("")},[pathname]);
 useEffect(()=>{if(!open)return;const outside=(e:Event)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))setOpen(false)};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setOpen(false)};document.addEventListener("focusin",outside);document.addEventListener("pointerdown",outside);document.addEventListener("keydown",key);return()=>{document.removeEventListener("focusin",outside);document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",key)}},[open]);
 useEffect(()=>{if(identity||busy||!error)return;const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!root.current?.contains(e.target))setError("")};const key=(e:KeyboardEvent)=>{if(e.key==="Escape")setError("")};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",key);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",key)}},[identity,busy,error]);
 function connect(){
  if(busy||popupCleanup.current)return;
  setBusy(true);setError("");
  // Open synchronously in the user click, before awaiting the network.
  const width=480,height=640,left=Math.max(0,window.screenX+(window.outerWidth-width)/2),top=Math.max(0,window.screenY+(window.outerHeight-height)/2);
  const popup=window.open("about:blank","_blank",`popup,width=${width},height=${height},left=${Math.round(left)},top=${Math.round(top)}`);
  if(!popup){setBusy(false);setError(t("Popup blocked. Open the login page below.","弹窗被浏览器拦截，请使用下方备用登录入口。"));return}
  let active=true,state="",checking=false,timer:number|undefined,channel:BroadcastChannel|undefined,closedSince:number|undefined;
  function cleanup(){
   if(!active)return;active=false;
   if(timer!==undefined)window.clearInterval(timer);
   window.removeEventListener("message",onMessage);window.removeEventListener("focus",onFocus);
   document.removeEventListener("pointerdown",onOutside);document.removeEventListener("keydown",onKey);
   channel?.close();popupCleanup.current=null;
   try{if(!popup?.closed)popup?.close()}catch{/* isolated window */}
  }
  function cancel(){
   if(!active)return;
   cleanup();setBusy(false);setError("");
  }
  function onOutside(e:PointerEvent){
   if(e.target instanceof Node&&!root.current?.contains(e.target))cancel();
  }
  function onKey(e:KeyboardEvent){if(e.key==="Escape")cancel()}
  function onFocus(){void check()}
  async function check(cancelIfClosed=false){
   if(!active||!state||checking)return;checking=true;
   try{
    const verified=await readExistingTelegramIdentity();
    if(active&&verified){recentAuthorization.current=null;cleanup();++generation.current;setIdentity(verified);setBusy(false);notifyTelegramIdentityChanged()}
    else if(active&&cancelIfClosed&&popup?.closed&&document.hasFocus())cancel();
   }
   catch{if(active&&cancelIfClosed&&popup?.closed&&document.hasFocus())cancel()}
   finally{checking=false}
  }
  function receive(value:unknown){
   if(!active||!state||!value||typeof value!=="object")return;
   const v=value as {type?:unknown;state?:unknown;success?:unknown};
   if(v.type!=="telegram-popup-result"||v.state!==state)return;
   // A message is a notification, never proof of identity.
   recentAuthorization.current=null;
   if(v.success===true)void check();
   else cancel();
  }
  function onMessage(e:MessageEvent){if(e.origin===window.location.origin&&e.source===popup)receive(e.data)}
  popupCleanup.current=cleanup;
  try{popup.document.title="Telegram Authorization"}catch{/* browser-controlled window */}
  window.addEventListener("message",onMessage);
  window.addEventListener("focus",onFocus);
  document.addEventListener("pointerdown",onOutside);document.addEventListener("keydown",onKey);
  try{channel=new BroadcastChannel(telegramPopupChannel);channel.onmessage=e=>receive(e.data)}catch{/* status polling remains available */}
  // The blank window is still same-origin before navigation, so a closed
  // reference here is a real cancellation, not cross-origin opener isolation.
  timer=window.setInterval(()=>{if(popup.closed)cancel()},250);
  void (async()=>{
   try{
    let target:URL;
    const cached=recentAuthorization.current;
    const startedAt=Date.now();
    try{
     if(cached&&cached.until>startedAt)target=cached.url;
     else{
      recentAuthorization.current=null;
      target=await beginTelegramAuthorization();
      if(active)recentAuthorization.current={url:target,until:startedAt+10000};
     }
    }
    catch(e){
     if(!active||popup.closed){cancel();return}
     if(failureCode(e)!=="CHALLENGE_RATE_LIMIT")throw e;
     // Keep the server's 10-second anti-abuse cooldown. A quick cancel/reopen
     // is ordinary interaction: retry once inside the already opened window.
     await new Promise<void>(resolve=>window.setTimeout(resolve,10200));
     if(!active||popup.closed){cancel();return}
     try{const retryStarted=Date.now();target=await beginTelegramAuthorization();if(active)recentAuthorization.current={url:target,until:retryStarted+10000}}
     catch(retryError){if(failureCode(retryError)==="CHALLENGE_RATE_LIMIT"){cancel();return}throw retryError}
    }
    if(!active||popup.closed){cancel();return}
    if(timer!==undefined){window.clearInterval(timer);timer=undefined}
    state=target.searchParams.get("state")!;
    markTelegramPopup(popup,state);
    popup.location.replace(target.href);
    const deadline=Date.now()+5*60*1000;
    timer=window.setInterval(()=>{
     const now=Date.now();
     if(now>=deadline){cancel();return}
     // COOP may sever a live popup reference. Wait until the marketplace
     // regains focus, and allow a short grace period for the server callback.
     if(popup.closed&&document.hasFocus())closedSince??=now;else closedSince=undefined;
     void check(closedSince!==undefined&&now-closedSince>=1500);
    },1000);
   }catch{if(active){if(popup.closed){cancel();return}cleanup();setBusy(false);setError(t("Unable to open Telegram authorization. Use the login page below.","无法打开 Telegram 授权，请使用下方备用登录入口。"))}}
  })();
 }
 async function logout(){
  if(busy)return;
  setBusy(true);setError("");
  try{const result=await telegramIdentityAction("logout",identity);if(!result.available)throw Error("Unavailable");++generation.current;setIdentity(null);setOpen(false);notifyTelegramIdentityChanged()}
  catch{setError(t("Logout not confirmed. Retry.","退出登录未确认，请重试。"))}
  finally{setBusy(false)}
 }
 function choose(item:MenuItem){
  if(item.action==="logout"){void logout();return}
  if(item.path){setOpen(false);navigate(item.path)}
 }
 const label=identity?.display_name?.trim()||(identity?.username?"@"+identity.username:"Telegram")
 const connectButton=<div className="account-anchor" ref={identity?undefined:root}>
  <button type="button" aria-busy={busy} aria-disabled={busy} className={telegramConnect} onClick={connect} translate="no"><TelegramConnectIcon/><span>{t("Connect Telegram","连接 Telegram")}</span></button>
  {!busy&&error&&<div className="absolute end-0 z-50 mt-2 w-64 max-w-[calc(100vw-2rem)] space-y-2 rounded-lg border border-white/10 bg-[#2d3948] p-3 text-sm" role="status">
   <p className="text-amber-200">{error}</p><Link to="/telegram-login" className="text-sky-300">{t("Open login page","打开备用登录页面")}</Link>
  </div>}
 </div>;
 const alert=error&&<p role="alert" className="px-3 py-2 text-xs text-red-200">{error}</p>
 if(inline)return <>
  <div data-account="telegram">
   <h2 className="account-section-title">Telegram</h2>
   {!identity&&connectButton}
   <WalletNavigation telegram inline guest={!identity} loggingOut={busy&&!!identity} onChoose={choose}/>
  </div>
  {children}
  {identity&&<div className="telegram-account-bar">
    <TelegramAvatar key={identity.telegram_id} identity={identity}/>
    <div><bdi dir="auto" translate="no">{label}</bdi><small>{t("Telegram account","Telegram 账号")}</small></div>
    <button type="button" data-entry="logout" disabled={busy} onClick={()=>void logout()}>{t("Log Out","退出登录")}</button>
    {alert}
  </div>}
 </>
 if(!identity)return connectButton
 return <div className="account-anchor" ref={root} onKeyDown={e=>accountKeys(e,setOpen)}>
  <button type="button" className={telegramConnect+" telegram-account-trigger"} aria-expanded={open} aria-haspopup="menu" aria-controls={open?"telegram-account-menu":undefined} onClick={()=>{setError("");setOpen(v=>!v)}}>
   <TelegramAvatar key={identity.telegram_id} identity={identity}/><bdi className="telegram-account-label" title={label} translate="no">{label}</bdi><svg viewBox="0 0 20 20" className={`h-4 w-4 shrink-0 fill-none stroke-current transition-transform ${open?"rotate-180":""}`} aria-hidden="true" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 7 6 6 6-6"/></svg>
  </button>
  {open&&<WalletNavigation telegram loggingOut={busy} onChoose={choose}/>}
  {open&&alert}
 </div>
}
