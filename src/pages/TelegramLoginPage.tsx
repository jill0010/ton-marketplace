import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {anonymousSupabase,ensureAnonymousSession} from "../lib/supabase";
import {useLanguage} from "../lib/useLanguage";
import {telegramConnect,TelegramConnectIcon} from "../components/FragmentConnectStyle";
type Identity={telegram_id:string;username:string|null;display_name:string|null;expires_at:string};
type Result={success:boolean;available:boolean;identity?:Identity|null;url?:string};
class LoginFailure extends Error {}
async function call(body:Record<string,unknown>):Promise<Result>{
 // The callback must use the same existing anonymous browser session; never
 // create a new actor while consuming a one-time Telegram authorization code.
 const session=body.action==="finish"||body.action==="logout"
  ?(await anonymousSupabase.auth.getSession()).data.session:await ensureAnonymousSession();
 if(!session?.user.is_anonymous)throw new LoginFailure("SESSION_REQUIRED");
 const {data,error}=await anonymousSupabase.functions.invoke("v4-telegram-login",{
  body,headers:{Authorization:"Bearer "+session.access_token}
 });
 if(error||data?.success!==true){
  let code=typeof data?.code==="string"?data.code:"";
  const ctx=(error as {context?:unknown}|null)?.context;
  if(ctx instanceof Response){try{const payload=await ctx.clone().json();if(typeof payload?.code==="string")code=payload.code}catch{/* response unavailable */}}
  throw new LoginFailure(/^[A-Z0-9_]{1,80}$/.test(code)?code:ctx instanceof Response?"HTTP_"+ctx.status:"NETWORK_OR_SESSION");
 }
 return data as Result;
}
function failureCode(e:unknown){return e instanceof LoginFailure?e.message:"NETWORK_OR_SESSION"}
export function TelegramLoginPage(){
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
  void (async()=>{try{if(code&&state&&!denied){const r=await call({action:"finish",code,state});if(!r.available)throw new LoginFailure("LOGIN_DISABLED");}else if(denied||code||state)setError(t("Login cancelled or incomplete.","登录取消或回调不完整。"));await loadStatus()}catch(e){showFailure(t("Telegram login could not be confirmed.","Telegram 登录未确认。"),e);try{await loadStatus()}catch{/* fail closed */}}finally{setBusy(false)}})();
 },[]);
 async function start(){setBusy(true);setError("");try{const r=await call({action:"start"});if(!r.available||!r.url)throw Error("Login unavailable");const u=new URL(r.url);if(u.origin!=="https://oauth.telegram.org"||u.pathname!=="/auth")throw Error("Invalid redirect");window.location.assign(u.href)}catch(e){showFailure(t("Unable to start Telegram login.","无法启动 Telegram 登录。"),e);setBusy(false)}}
 async function logout(){setBusy(true);setError("");try{await call({action:"logout"});await load()}catch(e){showFailure(t("Logout not confirmed.","退出登录未确认。"),e)}finally{setBusy(false)}}
 return <main className="mx-auto max-w-xl space-y-4 rounded-xl border border-white/10 p-6">
 <h1 className="text-2xl font-semibold" translate="no">Telegram Login</h1>
 <p className="text-sm text-zinc-400">{t("Telegram identity is separate from TON wallet authorization. No Telegram passwords or verification codes are collected by the marketplace.","Telegram 身份独立于 TON 钱包授权。商城不收集 Telegram 密码或验证码。")}</p>
 {error&&<p role="alert" className="text-amber-300">{error}</p>}
 {!busy&&!available&&error&&<button type="button" className={telegramConnect} onClick={()=>{setBusy(true);setError("");void loadStatus().catch(e=>showFailure(t("Unable to read login status.","无法读取登录状态。"),e)).finally(()=>setBusy(false))}}>{t("Retry status","重试登录状态")}</button>}
 {busy?<p role="status">{t("Checking…","正在核验…")}</p>:!available?<p>{t("Telegram login is not released yet.","Telegram 登录暂未开放。")}</p>:identity?<><p className="font-medium">{identity.display_name??identity.username??"Telegram"}</p>{identity.username&&<p>@{identity.username}</p>}<p className="text-sm text-zinc-400">Telegram ID: {identity.telegram_id}</p><button className="rounded border px-3 py-2" onClick={()=>void logout()}>{t("Log out of Telegram","退出 Telegram 登录")}</button></>:<button type="button" className={telegramConnect} onClick={()=>void start()} translate="no"><TelegramConnectIcon/><span>Connect Telegram</span></button>}
 <Link className="block text-sky-300" to="/">{t("Back to marketplace","返回商城")}</Link>
 </main>
}
