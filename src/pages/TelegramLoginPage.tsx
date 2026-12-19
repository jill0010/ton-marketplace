import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {call,telegramIdentityAction,LoginFailure,failureCode,notifyTelegramIdentityChanged,telegramIdentityChanged,telegramPopupState,finishTelegramPopup,type Identity} from "../lib/telegram-login";
import {useLanguage} from "../lib/useLanguage";
import {hasOpsTelegramMarker,finishOpsTelegram} from "../lib/ops-telegram-login";
import {telegramConnect,TelegramConnectIcon} from "../components/FragmentConnectStyle";
export function TelegramLoginPage(){
 const [admin]=useState(()=>hasOpsTelegramMarker());
 return admin?<OpsTelegramCallback/>:<CustomerTelegramLoginPage/>;
}
function OpsTelegramCallback(){
 const started=useRef(false),[error,setError]=useState(""),[done,setDone]=useState(false);
 useEffect(()=>{
  if(started.current)return;started.current=true;
  let active=true;const leave=()=>{active=false};
  window.addEventListener("pagehide",leave);
  const params=new URLSearchParams(window.location.search);window.history.replaceState(window.history.state,"",window.location.pathname);
  void finishOpsTelegram(params,()=>active).then(()=>{if(active)setDone(true)}).catch(e=>{if(active)setError(e instanceof Error?e.message:"管理员 Telegram 验证未完成")});
  return()=>{active=false;window.removeEventListener("pagehide",leave)};
 },[]);
 return <main className="mx-auto max-w-xl space-y-4 rounded-xl border border-white/10 p-6"><h1 className="text-xl font-semibold">管理员 Telegram 身份绑定</h1>{error?<p role="alert">{error}</p>:done?<p>数字 Telegram ID 已核验绑定。请先启动 @NFTtzbot，消息送达仍需实际验收。</p>:<p>正在验证官方授权…</p>}{(error||done)&&<Link to="/admin/tasks" className="text-sky-300">返回运营后台</Link>}</main>
}
function CustomerTelegramLoginPage(){
 const {t}=useLanguage();
 const [identity,setIdentity]=useState<Identity|null>(null),[available,setAvailable]=useState(false),[busy,setBusy]=useState(true),[error,setError]=useState("");
 const started=useRef(false);
 async function load(){const r=await call({action:"status"});setAvailable(r.available);setIdentity(r.identity??null)}
 async function loadStatus(){try{await load()}catch{await new Promise<void>(resolve=>window.setTimeout(resolve,800));await load()}}
 function showFailure(prefix:string,e:unknown){setError(prefix+" ["+failureCode(e)+"]")}
 useEffect(()=>{
  if(started.current)return;started.current=true;
  const q=new URLSearchParams(window.location.search),code=q.get("code"),state=q.get("state"),denied=q.has("error");
  if(code||state||denied)window.history.replaceState(window.history.state,"",window.location.pathname);
  const popupState=telegramPopupState();
  void (async()=>{
   let success=false;
   try{
    if(code&&state&&!denied){
     const r=await call({action:"finish",code,state});
     if(!r.available)throw new LoginFailure("LOGIN_DISABLED");
     success=true;
    }else if(denied||code||state)setError(t("Login cancelled or incomplete.","登录取消或回调不完整。"));
    await loadStatus();
   }catch(e){showFailure(t("Telegram login could not be confirmed.","Telegram 登录未确认。"),e);try{await loadStatus()}catch{/* fail closed */}}
   finally{setBusy(false);notifyTelegramIdentityChanged();if(popupState&&(state===popupState||denied))finishTelegramPopup(popupState,success)}
  })();
 },[]);
 useEffect(()=>{const refresh=()=>{void loadStatus().catch(()=>{setIdentity(null);setAvailable(false)})};window.addEventListener(telegramIdentityChanged,refresh);return()=>window.removeEventListener(telegramIdentityChanged,refresh)},[]);
 async function start(){setBusy(true);setError("");try{const r=await call({action:"start"});if(!r.available||!r.url)throw Error("Login unavailable");const u=new URL(r.url);if(u.origin!=="https://oauth.telegram.org"||u.pathname!=="/auth")throw Error("Invalid redirect");window.location.assign(u.href)}catch(e){showFailure(t("Unable to start Telegram login.","无法启动 Telegram 登录。"),e);setBusy(false)}}
 async function refreshAvatar(){setBusy(true);setError("");try{const r=await telegramIdentityAction("refresh-avatar",identity);if(!r.available)throw new LoginFailure("LOGIN_DISABLED");await load();notifyTelegramIdentityChanged()}catch(e){showFailure(t("Profile photo unavailable.","暂无法读取头像。"),e)}finally{setBusy(false)}}
 async function logout(){setBusy(true);setError("");try{const r=await telegramIdentityAction("logout",identity);if(!r.available)throw new LoginFailure("LOGIN_DISABLED");await load();notifyTelegramIdentityChanged()}catch(e){showFailure(t("Logout not confirmed.","退出登录未确认。"),e)}finally{setBusy(false)}}
 return <main className="mx-auto max-w-xl space-y-4 rounded-xl border border-white/10 p-6">
 <h1 className="text-2xl font-semibold" translate="no">Telegram Login</h1>
 <p className="text-sm text-zinc-400">{t("Telegram identity is separate from TON wallet authorization. No Telegram passwords or verification codes are collected by the marketplace.","Telegram 身份独立于 TON 钱包授权。商城不收集 Telegram 密码或验证码。")}</p>
 {error&&<p role="alert" className="text-amber-300">{error}</p>}
 {!busy&&!available&&error&&<button type="button" className={telegramConnect} onClick={()=>{setBusy(true);setError("");void loadStatus().catch(e=>showFailure(t("Unable to read login status.","无法读取登录状态。"),e)).finally(()=>setBusy(false))}}>{t("Retry status","重试登录状态")}</button>}
 {busy?<p role="status">{t("Checking…","正在核验…")}</p>:!available?<p>{t("Telegram login is not released yet.","Telegram 登录暂未开放。")}</p>:identity?<><p className="font-medium">{identity.display_name??identity.username??"Telegram"}</p>{identity.username&&<p>@{identity.username}</p>}<p className="text-sm text-zinc-400">Telegram ID: {identity.telegram_id}</p><button type="button" className={telegramConnect} onClick={()=>void refreshAvatar()}>{t("Refresh profile photo","更新 Telegram 头像")}</button><button className="ml-2 rounded border px-3 py-2" onClick={()=>void logout()}>{t("Log out of Telegram","退出 Telegram 登录")}</button></>:<button type="button" className={telegramConnect} onClick={()=>void start()} translate="no"><TelegramConnectIcon/><span>Connect Telegram</span></button>}
 <Link className="block text-sky-300" to="/">{t("Back to marketplace","返回商城")}</Link>
 </main>
}
