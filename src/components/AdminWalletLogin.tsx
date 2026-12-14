import {useEffect,useRef,useState} from "react";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {anonymousSupabase,ensureAnonymousSession,supabase} from "../lib/supabase";
type ProofInput={address:string;network:string;public_key?:string;proof:Record<string,unknown>};
export function AdminWalletLogin({onSuccess}:{onSuccess?:()=>void}){
 const [ton]=useTonConnectUI(),[stage,setStage]=useState<"idle"|"scan"|"code"|"verify">("idle"),[code,setCode]=useState(""),[error,setError]=useState("");
 const pending=useRef<string|null>(null),proof=useRef<ProofInput|null>(null),active=useRef(true),busy=useRef(false),generation=useRef(0);
 function reset(){++generation.current;pending.current=null;proof.current=null;busy.current=false;setStage("idle");setCode("");ton.setConnectRequestParameters(null)}
 useEffect(()=>{
  active.current=true;
  const off=ton.onStatusChange(wallet=>{
   if(!active.current)return;
   if(!wallet){if(proof.current){reset();setError("钱包已断开，请重新扫码。")}return}
   if(proof.current&&wallet.account.address!==proof.current.address){reset();setError("钱包已切换，请重新扫码。");return}
   if(!pending.current)return;
   const p=wallet.connectItems?.tonProof,a=wallet.account;
   if(!p||!("proof" in p)||p.proof.payload!==pending.current||a.chain!=="-239"||!a.walletStateInit){reset();setError("未取得有效的钱包身份签名，请重新扫码。");return}
   proof.current={address:a.address,network:a.chain,public_key:a.publicKey,proof:{...p.proof,state_init:a.walletStateInit}};
   pending.current=null;setStage("code");setError("");
  });
  const modal=ton.onModalStateChange(s=>{if(s.status==="closed"&&s.closeReason==="action-cancelled"&&pending.current){reset();setError("")}});
  return()=>{active.current=false;++generation.current;pending.current=null;proof.current=null;off();modal();ton.setConnectRequestParameters(null)};
 },[ton]);
 async function scan(){
  if(busy.current)return;
  busy.current=true;const g=++generation.current;
  setError("");setCode("");proof.current=null;pending.current=null;setStage("scan");
  try{
   const existing=await supabase.auth.getSession();
   if(existing.error)throw Error("无法检查管理员会话");
   if(existing.data.session?.user.is_anonymous===false){onSuccess?.();reset();return}
   await ensureAnonymousSession();
   if(!active.current||g!==generation.current)return;
   const r=await anonymousSupabase.rpc("v4_ops_wallet_login_challenge");
   if(r.error||r.data?.success!==true||! /^[a-f0-9]{64}$/.test(r.data?.payload??""))throw Error("钱包免密码入口暂不可用，请使用邮箱恢复入口。");
   if(!active.current||g!==generation.current)return;
   if(ton.connected)await ton.disconnect();
   if(!active.current||g!==generation.current)return;
   pending.current=r.data.payload;
   ton.setConnectionNetwork("-239");
   ton.setConnectRequestParameters({state:"ready",value:{tonProof:r.data.payload}});
   await ton.openModal();
  }catch(e){if(active.current&&g===generation.current){reset();setError(e instanceof Error?e.message:"无法发起钱包登录")}}
  finally{if(g===generation.current)busy.current=false}
 }
 async function verify(){
  if(busy.current||stage!=="code"||!proof.current||!/^\d{6}$/.test(code))return;
  busy.current=true;const g=generation.current,p=proof.current;
  setError("");setStage("verify");
  try{
   const r=await anonymousSupabase.functions.invoke("v4-ops-wallet-login",{body:{...p,code}});
   if(!active.current||g!==generation.current)return;
   if(r.error||r.data?.success!==true||r.data.address!==p.address||typeof r.data.access_token!=="string"||typeof r.data.refresh_token!=="string"||ton.wallet?.account.address!==p.address||ton.wallet?.account.chain!=="-239")throw Error("钱包登录未通过。请核对授权钱包和六位验证器验证码，30秒后重新扫码。");
   const session=await supabase.auth.setSession({access_token:r.data.access_token,refresh_token:r.data.refresh_token});
   if(session.error||session.data.user?.is_anonymous!==false)throw Error("正式会话未能建立，请重试。");
   if(active.current&&g===generation.current){reset();onSuccess?.()}
  }catch(e){if(active.current&&g===generation.current){reset();setError(e instanceof Error?e.message:"登录失败")}}
 }
 return <section className="space-y-3">
  <button type="button" disabled={stage==="scan"||stage==="verify"} onClick={()=>void scan()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2589d9] px-4 py-3 text-sm font-semibold text-white hover:bg-[#2079bf] disabled:opacity-50"><svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth="1.8" aria-hidden="true"><path d="M3.5 5.2h17L12 20.3 3.5 5.2ZM12 5.2v15.1"/></svg>{stage==="scan"?"请在钱包中确认…":stage==="verify"?"正在安全登录…":"Connect TON"}</button>
  <p className="text-sm text-zinc-400">使用已授权管理员钱包扫码或手机连接，签名仅验证身份，不转账。</p>
  {stage==="code"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void verify()}}><label className="block text-sm">现有验证器六位验证码<input className="mt-1 block w-full rounded-lg border border-white/15 bg-[#11151e] p-3" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label><button className="w-full rounded-lg bg-white px-4 py-2 text-black disabled:opacity-50" disabled={code.length!==6}>安全登录管理后台</button></form>}
  {stage==="scan"&&<button type="button" className="text-sm underline" onClick={()=>{ton.closeModal();reset()}}>取消</button>}
  {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
 </section>
}
