import {useEffect,useState,type ReactNode} from "react";
import {supabase} from "../lib/supabase";
export function AdsAdminMfa({children,client=supabase,title="Ads 管理员安全验证"}:{children:ReactNode;client?:typeof supabase;title?:string}){
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[checked,setChecked]=useState(false),[error,setError]=useState("");
 const [factors,setFactors]=useState<{id:string;label:string}[]>([]),[factor,setFactor]=useState(""),[qr,setQr]=useState(""),[code,setCode]=useState("");
 async function inspect(){
  setBusy(true);setError("");setReady(false);
  try{
   const a=await client.auth.mfa.getAuthenticatorAssuranceLevel();if(a.error)throw a.error;
   if(a.data.currentLevel==="aal2"){setReady(true);return}
   const r=await client.auth.mfa.listFactors();if(r.error)throw r.error;
   const list=r.data.totp.filter(x=>x.status==="verified").map(x=>({id:x.id,label:x.friendly_name||"验证器"}));
   setFactors(list);setFactor(list[0]?.id??"");setQr("");
  }catch{setError("无法读取二次验证状态，请重新登录后重试。")}finally{setChecked(true);setBusy(false)}
 }
 useEffect(()=>{void inspect()},[]);
 async function enroll(){
  if(busy||!checked||factors.length||factor)return;
  setBusy(true);setError("");
  try{
   const r=await client.auth.mfa.enroll({factorType:"totp",friendlyName:"Ads 管理员 "+new Date().toISOString()});
   if(r.error)throw r.error;
   const image=r.data.totp.qr_code;
   if(!image.startsWith("data:image/svg+xml;"))throw Error("Invalid QR");
   setFactor(r.data.id);setQr(image);
  }catch{setError("绑定验证器失败。请检查 Supabase MFA 是否启用，或重新登录后重试。")}finally{setBusy(false)}
 }
 async function verify(){
  if(busy||!factor||!/^\d{6}$/.test(code))return;
  setBusy(true);setError("");
  try{
   const r=await client.auth.mfa.challengeAndVerify({factorId:factor,code});if(r.error)throw r.error;
   const a=await client.auth.mfa.getAuthenticatorAssuranceLevel();
   if(a.error||a.data.currentLevel!=="aal2")throw Error("MFA session missing");
   setQr("");setCode("");setReady(true);
  }catch{setError("二次验证未完成，请检查验证码及手机时间后重试。")}finally{setBusy(false)}
 }
 if(ready)return <>{children}</>;
 return <section className="space-y-4 rounded-xl border border-white/10 p-5"><h1 className="text-xl font-semibold">{title}</h1><p>此工作台要求验证器二次验证，不影响其他业务页面。</p>{!checked&&<p>正在读取安全验证状态…</p>}{error&&<p role="alert" className="text-red-300">{error}</p>}{checked&&!factor&&!error&&<><p>首次使用，请在手机验证器中扫描二维码并输入六位验证码。不要将二维码或验证码发送给任何人。</p><button disabled={busy} className="rounded border px-3 py-2" onClick={()=>void enroll()}>绑定验证器</button></>}{qr&&<img className="w-52 max-w-full rounded bg-white p-2" src={qr} alt="验证器绑定二维码"/>}{factors.length>1&&<select value={factor} disabled={busy} className="rounded bg-[#151923] p-2" onChange={e=>setFactor(e.target.value)}>{factors.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select>}{factor&&<form className="space-y-3" onSubmit={e=>{e.preventDefault();void verify()}}><label className="block">六位验证码<input className="block rounded border border-white/15 bg-[#151923] p-2" value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label><button disabled={busy||code.length!==6} className="rounded bg-sky-800 px-4 py-2">完成安全验证</button></form>}{!qr&&<button disabled={busy} className="rounded border px-3 py-2" onClick={()=>void inspect()}>重新检查验证状态</button>}</section>
}
