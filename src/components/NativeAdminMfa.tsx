import {useEffect,useMemo,useSyncExternalStore,type ReactNode} from "react";
import type {SupabaseClient} from "@supabase/supabase-js";
import {createAdsMfaController} from "../lib/ads-mfa-controller";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs";
export function NativeAdminMfa({children,client,title="Ads 管理员安全验证"}:{children:ReactNode;client:SupabaseClient;title?:string}){
 const gate=useMemo(()=>createAdsMfaController({
  exclusive:exclusiveAdminAuth,
  now:()=>Date.now(),
  session:async()=>{const r=await withAdminReadDeadline(()=>client.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session},
  assurance:async()=>{const r=await withAdminReadDeadline(()=>client.auth.mfa.getAuthenticatorAssuranceLevel(),8000);if(r.error)throw r.error;return r.data.currentLevel},
  factors:async()=>{const r=await withAdminReadDeadline(()=>client.auth.mfa.listFactors(),8000);if(r.error)throw r.error;return r.data.totp.filter(x=>x.status==="verified").map(x=>({id:x.id,label:x.friendly_name||"验证器"}))},
  enroll:async()=>{const r=await client.auth.mfa.enroll({factorType:"totp",friendlyName:"Ads 管理员 "+new Date().toISOString()});if(r.error)throw r.error;return {id:r.data.id,image:r.data.totp.qr_code}},
  verify:async(factorId,code)=>{const r=await client.auth.mfa.challengeAndVerify({factorId,code});if(r.error)throw r.error}
 }),[client]);
 const {ready,busy,checked,error,factors,factor,qr,code}=useSyncExternalStore(gate.subscribe,gate.getSnapshot,gate.getSnapshot);
 useEffect(()=>{
  gate.start();
  let timer:number|undefined;
  const schedule=()=>{if(timer!==undefined)window.clearTimeout(timer);timer=window.setTimeout(()=>void gate.inspect(),0)};
  const {data:{subscription}}=client.auth.onAuthStateChange((event,session)=>{
   // Never await an Auth call inside its state-change callback.
   if(gate.authEvent(event,session))schedule();
   else if(event==="SIGNED_OUT"||!session){if(timer!==undefined)window.clearTimeout(timer);timer=undefined}
  });
  let off=()=>{};
  try{off=subscribeAdminInvalidation(()=>{if(timer!==undefined)window.clearTimeout(timer);timer=undefined;gate.invalidate()})}catch{gate.invalidate()}
  schedule();
  const clock=window.setInterval(gate.tick,1000);
  const visible=()=>{if(document.visibilityState==="visible")gate.tick()};
  document.addEventListener("visibilitychange",visible);
  return()=>{if(timer!==undefined)window.clearTimeout(timer);window.clearInterval(clock);document.removeEventListener("visibilitychange",visible);subscription.unsubscribe();off();gate.stop()};
 },[client,gate]);
 if(ready)return <>{children}</>;
 return <section className="space-y-4 rounded-xl border border-white/10 p-5"><h1 className="text-xl font-semibold">{title}</h1><p>此工作台要求验证器二次验证，不影响其他业务页面。</p>{!checked&&<p>正在读取安全验证状态…</p>}{error&&<p role="alert" className="text-red-300">{error}</p>}{checked&&!factor&&!error&&<><p>首次使用，请在手机验证器中扫描二维码并输入六位验证码。不要将二维码或验证码发送给任何人。</p><button disabled={busy} className="rounded border px-3 py-2" onClick={()=>void gate.enroll()}>绑定验证器</button></>}{qr&&<img className="w-52 max-w-full rounded bg-white p-2" src={qr} alt="验证器绑定二维码"/>}{factors.length>1&&<select value={factor} disabled={busy} className="rounded bg-[#151923] p-2" onChange={e=>gate.setFactor(e.target.value)}>{factors.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select>}{factor&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void gate.verify()}}><label className="block">六位验证码<input className="block rounded border border-white/15 bg-[#151923] p-2" value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} onChange={e=>gate.setCode(e.target.value)}/></label><button disabled={busy||code.length!==6} className="rounded bg-sky-800 px-4 py-2">完成安全验证</button></form>}{!qr&&<button disabled={busy} className="rounded border px-3 py-2" onClick={()=>void gate.inspect(true)}>重新检查验证状态</button>}</section>
}
