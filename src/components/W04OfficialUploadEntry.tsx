import {useEffect,useRef,useState,type FormEvent} from "react";
import {createClient,type SupabaseClient} from "@supabase/supabase-js";
import {NativeAdminMfa} from "./NativeAdminMfa";
import {OfficialProductUploadPanel} from "./OfficialProductUploadPanel";
import {adminNativeScope,sameAdminNativeSession} from "../lib/admin-native-scope";
import {createOfficialProductApi,type OfficialProductApi} from "../lib/w04OfficialProducts";
import {w04StagingTarget} from "../lib/w04-staging-target.mjs";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";

// W04 uses the existing native Auth/MFA mechanism, but never writes the shared
// legacy admin/customer session or trusts a browser configured root UID.
export function W04OfficialUploadEntry(){
 const target=w04StagingTarget({enabled:import.meta.env.VITE_W04_OFFICIAL_UPLOAD_ENABLED,
  projectRef:import.meta.env.VITE_W04_TARGET_PROJECT_REF,url:import.meta.env.VITE_SUPABASE_URL,
  expectedOrigin:import.meta.env.VITE_W04_ADMIN_ORIGIN,origin:window.location.origin,key:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY});
 if(!target)return <main role="status" className="p-6">官方商品上传未授权此环境，不进入旧业务后台。</main>;
 return <IsolatedLogin url={target.url} publishableKey={target.key}/>;
}
const field="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2";
function IsolatedLogin({url,publishableKey}:{url:string;publishableKey:string}){
 const [client,setClient]=useState<SupabaseClient|null>(null),[logged,setLogged]=useState(false),[busy,setBusy]=useState(false),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[message,setMessage]=useState("");
 const alive=useRef(false),running=useRef(false),identity=useRef<string|null>(null);
 useEffect(()=>{
  alive.current=true;
  const c=createClient(url,publishableKey,{auth:{storageKey:"w04-staging-"+crypto.randomUUID(),persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  setClient(c);
  const {data:{subscription}}=c.auth.onAuthStateChange((event,s)=>{
   if(event==="SIGNED_OUT"||identity.current&&(!s||s.user.id!==identity.current)){
    identity.current=null;setLogged(false);setMessage("本页会话已失效，请重新进入。");
   }
  });
  return()=>{alive.current=false;identity.current=null;subscription.unsubscribe();void c.auth.dispose()};
 },[url,publishableKey]);
 async function login(e:FormEvent){
  e.preventDefault();if(!client||running.current)return;
  running.current=true;setBusy(true);setMessage("");const pass=password;setPassword("");
  try{
   const r=await client.auth.signInWithPassword({email:email.trim(),password:pass});
   if(!alive.current)return;
   if(r.error||!r.data.session||!adminNativeScope(r.data.session,Date.now()))throw Error("LOGIN_HOLD");
   identity.current=r.data.session.user.id;setLogged(true);
  }catch{if(alive.current)setMessage("登录未确认，请核对专属 Staging 账号。")}
  finally{running.current=false;if(alive.current)setBusy(false)}
 }
 if(!client)return <p role="status">正在准备独立会话…</p>;
 return <main className="mx-auto max-w-3xl space-y-4 p-4 text-zinc-100"><h1 className="text-xl font-semibold">官方商品管理 · Staging</h1>
  {logged?<NativeAdminMfa client={client} title="官方商品管理员安全验证"><VerifiedUpload client={client}/></NativeAdminMfa>:
   <form className="space-y-3 mx-auto max-w-md" onSubmit={e=>void login(e)}>
    <label className="block">专属账号邮箱<input className={field} type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label className="block">密码<input className={field} type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
    <button disabled={busy} className="rounded bg-indigo-600 px-4 py-2">{busy?"正在核验…":"登录"}</button>
   </form>}
  {message&&<p role="status">{message}</p>}
 </main>;
}
function VerifiedUpload({client}:{client:SupabaseClient}){
 const [api,setApi]=useState<OfficialProductApi|null>(null),[message,setMessage]=useState("正在核对服务端根管理员授权…");
 useEffect(()=>{
  let active=true;setApi(null);
  async function read(){
   const r=await withAdminReadDeadline(()=>client.auth.getSession(),8000);
   if(r.error||!r.data.session)throw Error("FORBIDDEN");return r.data.session;
  }
  void (async()=>{
   try{
    const scope=adminNativeScope(await read(),Date.now());
    if(!scope||scope.aal!=="aal2"||!active)throw Error("FORBIDDEN");
    const next=createOfficialProductApi(async(action,items)=>{
     const s=await read(),current=adminNativeScope(s,Date.now());
     if(!active||!current||current.aal!=="aal2"||!sameAdminNativeSession(scope,current))throw Error("FORBIDDEN");
     const {data,error}=await client.functions.invoke("w04-official-product-admin",{headers:{Authorization:"Bearer "+s.access_token},body:{action,items}});
     if(!active)throw Error("COMMIT_UNKNOWN_HOLD");
     if(error){let code="OPERATION_UNAVAILABLE_HOLD";try{const body=await (error as {context?:Response}).context?.clone().json();if(typeof body?.error==="string")code=body.error}catch{/* generic HOLD */}throw Error(code)}
     if(data?.success!==true||!Array.isArray(data.items))throw Error("OPERATION_UNAVAILABLE_HOLD");
     return data.items;
    });
    await next.checkAccess();
    if(active)setApi(next);
   }catch{if(active)setMessage("官方商品根权限或接口尚未开放，本页停止操作。")}
  })();
  return()=>{active=false};
 },[client]);
 return api?<OfficialProductUploadPanel api={api}/>:<p role="status">{message}</p>;
}
