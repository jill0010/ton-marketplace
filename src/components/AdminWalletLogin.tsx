import {useEffect,useRef,useState,type Ref} from "react";
import {tonConnect} from "./FragmentConnectStyle";
import {useTonConnectUI,useTonWallet} from "@tonconnect/ui-react";
import {anonymousSupabase,ensureAnonymousSession,supabase} from "../lib/supabase";
import {adminWalletLoginError,type AdminWalletAdmission} from "../lib/admin-wallet-admission";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";
import {adminNativeScope} from "../lib/admin-native-scope";
import {sameAdminLoginOrigin,requireAdminContinuity,adminWalletCurrent} from "../lib/admin-operation-scope";
import {exclusiveAdminAuth,subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs";
async function readNativeSession(){
 const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);
 if(r.error)throw r.error;return r.data.session;
}
// Existing admin admission RPCs use the captured bearer, never a replacement session.
async function admissionRpc(name:"v4_ops_fast_session_status"|"v4_ops_resume_session"|"v4_ops_fast_session_start",token:string){
 const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:"{}",signal:AbortSignal.timeout(10000)});
 const data=await r.json().catch(()=>null);return {error:r.ok?null:Error("Admin admission rejected"),data:r.ok?data:null};
}
type ProofInput={address:string;network:string;public_key?:string;proof:Record<string,unknown>};
const PENDING_KEY="freegment-admin-wallet-login-v1",WAIT_MS=90000;
function readPending():{payload:string;at:number;walletOnly?:boolean}|null{
 try{const p=JSON.parse(sessionStorage.getItem(PENDING_KEY)??"null");return p&&/^[a-f0-9]{64}$/.test(p.payload??"")&&Number.isSafeInteger(p.at)&&Date.now()>=p.at&&Date.now()-p.at<WAIT_MS?p:null}catch{return null}
}
function savePending(p:{payload:string;at:number;walletOnly?:boolean}|null){try{if(p)sessionStorage.setItem(PENDING_KEY,JSON.stringify(p));else sessionStorage.removeItem(PENDING_KEY)}catch{/* in-memory flow still works */}}

export function AdminWalletLogin({onSuccess,buttonRef,compact=false,onBegin,onFinish}:{onSuccess?:(admission:AdminWalletAdmission)=>void;buttonRef?:Ref<HTMLButtonElement>;compact?:boolean;onBegin?:()=>void;onFinish?:()=>void}){
 const [ton]=useTonConnectUI(),[stage,setStage]=useState<"idle"|"scan"|"code"|"verify">("idle"),[code,setCode]=useState(""),[error,setError]=useState("");
 const wallet=useTonWallet();
 const [invitation,setInvitation]=useState("");const activation=useRef("");
 const [verifySeconds,setVerifySeconds]=useState(0),[verifyStep,setVerifyStep]=useState("");
 useEffect(()=>{if(stage!=="verify")return;const started=Date.now();setVerifySeconds(0);const timer=window.setInterval(()=>setVerifySeconds(Math.floor((Date.now()-started)/1000)),1000);return()=>window.clearInterval(timer)},[stage]);
 const [installed,setInstalled]=useState<{appName:string;name:string}[]>([]);
 const [diagnostic,setDiagnostic]=useState("尚未申请登录挑战"),[elapsed,setElapsed]=useState(0),[walletChoice,setWalletChoice]=useState("");
 const pending=useRef<string|null>(null),pendingAt=useRef(0),proof=useRef<ProofInput|null>(null),active=useRef(true),busy=useRef(false),generation=useRef(0),owned=useRef(false),walletOnly=useRef(false),verifying=useRef(false);
 const finishRef=useRef(onFinish);finishRef.current=onFinish;
 function release(){if(owned.current){owned.current=false;finishRef.current?.()}}
 function reset(){++generation.current;activation.current="";pending.current=null;pendingAt.current=0;savePending(null);proof.current=null;busy.current=false;verifying.current=false;setStage("idle");setCode("");ton.setConnectRequestParameters(null);release()}
 useEffect(()=>{
  active.current=true;
  let offCoordination=()=>{};
  try{offCoordination=subscribeAdminInvalidation(()=>{if(active.current&&owned.current){reset();setError("其他标签页的登录状态已变化，请重新连接。")}})}catch{/* Session mutations fail closed. */}
  void ton.getWallets().then(list=>{if(active.current)setInstalled(list.filter(w=>"injected" in w&&w.injected===true).map(w=>({appName:w.appName,name:w.name})))}).catch(()=>{});
  const previous=readPending();
  if(previous){owned.current=true;onBegin?.();pending.current=previous.payload;pendingAt.current=previous.at;walletOnly.current=previous.walletOnly===true;setStage("scan");setDiagnostic("已恢复本次挑战，等待钱包回执")}
  function observe(wallet:typeof ton.wallet){
   if(!active.current)return;
   if(!wallet){if(pending.current)setDiagnostic("挑战已生成，尚未收到钱包连接回执");if(proof.current){reset();setError("钱包已断开，请重新扫码。")}return}
   if(proof.current&&(wallet.account.address!==proof.current.address||wallet.account.chain!==proof.current.network)){reset();setError("钱包或网络已切换，请重新扫码。");return}
   if(!pending.current)return;
   if(Date.now()-pendingAt.current>=WAIT_MS){reset();setError("扫码等待已超时，请重新发起钱包连接。");return}
   const p=wallet.connectItems?.tonProof,a=wallet.account;
   // Restored wallets may initially lack a proof or carry a previous attempt.
   // Keep waiting for the exact newly issued nonce; never accept the old proof.
   if(!p){setDiagnostic("钱包已连接，但尚未返回 TON Proof 签名");return;}
   if(!("proof" in p)){reset();setError("钱包拒绝身份签名或不支持 TON Proof，请重新连接。");return}
   if(p.proof.payload!==pending.current){setDiagnostic("钱包返回的是旧挑战签名，正在等待本次签名");return;}
   if(a.chain!=="-239"||!a.walletStateInit){reset();setError("钱包主网或 StateInit 信息无效，请重新扫码。");return}
   const expected=window.location.origin==="https://freegment.com"?"freegment.com":"ton-marketplace-cvj.pages.dev";
   if(p.proof.domain.value!==expected){reset();setError("钱包签名域名与当前网站不一致。请断开旧网站连接，刷新正式网站后重新扫码，暂不提交验证码。");return}
   proof.current={address:a.address,network:a.chain,public_key:a.publicKey,proof:{...p.proof,state_init:a.walletStateInit}};
   // Preserve only the short-lived nonce in this tab until login is submitted;
   // never persist the signature, TOTP or tokens.
   pending.current=null;setError("");
   ton.closeModal();ton.closeSingleWalletModal();
   if(walletOnly.current)void verify(proof.current,undefined,true);else{setStage("code");setDiagnostic("已收到匹配的身份签名，等待 MFA")}
  }
  const off=ton.onStatusChange(observe,()=>{if(active.current&&pending.current){reset();setError("钱包连接失败或已拒绝，请重新扫码。")}});
  // Modal closure alone is not evidence that a remote wallet cancelled.
  // The signed callback may arrive later; explicit Cancel or timeout ends it.
  const check=()=>{if(!active.current)return;if(pending.current)setElapsed(Math.max(0,Math.floor((Date.now()-pendingAt.current)/1000)));if(pending.current&&Date.now()-pendingAt.current>=WAIT_MS){reset();setError("未收到钱包签名回执。请确认手机钱包已点击连接并签名，再重新扫码。");return}if(pending.current)observe(ton.wallet)};
  const timer=window.setInterval(check,500);
  window.addEventListener("focus",check);
  void ton.connectionRestored.then(check).catch(()=>{});
  check();
  return()=>{active.current=false;++generation.current;offCoordination();off();window.clearInterval(timer);window.removeEventListener("focus",check);release()};
 },[ton]);
 async function scan(preferred=walletChoice){
  if(busy.current)return;
  const invite=compact?"":invitation.trim();
  if(invite&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invite)){setError("请输入根管理员生成的有效一次性邀请编号。");return;}
  activation.current=invite;
  busy.current=true;owned.current=true;onBegin?.();const g=++generation.current;
  setError("");setCode("");proof.current=null;pending.current=null;pendingAt.current=0;savePending(null);setElapsed(0);setDiagnostic("正在申请新的登录挑战");setStage("scan");
  try{
   // A stale formal session does not prove the wallet for this login.
   // Keep the passwordless flow independent from the old recovery path.
   // Prepare the existing anonymous requester in parallel with bridge restoration.
   // The single-use challenge is still requested only once, after both are ready.
   await Promise.all([withAdminReadDeadline(()=>ton.connectionRestored,10000),ensureAnonymousSession()]);
   if(!active.current||g!==generation.current)return;
   const challenge=anonymousSupabase.rpc("v4_ops_wallet_login_challenge");
   // Start the challenge while closing the prior bridge connection. Never reuse
   // an old wallet proof and never retry a consumed challenge automatically.
   const [r]=await Promise.all([challenge,ton.connected?ton.disconnect():Promise.resolve()]);
   if(r.error||r.data?.success!==true||! /^[a-f0-9]{64}$/.test(r.data?.payload??""))throw Error("钱包免密码入口暂不可用，请使用邮箱恢复入口。");
   if(!active.current||g!==generation.current)return;
   pending.current=r.data.payload;pendingAt.current=Date.now();walletOnly.current=r.data.wallet_only===true;
   if(activation.current&&!walletOnly.current)throw Error("当前尚未开放员工纯钱包激活。");
   // Do not persist invitation or activation challenge in browser storage.
   if(!activation.current)savePending({payload:r.data.payload,at:pendingAt.current,walletOnly:walletOnly.current});
   ton.setConnectionNetwork("-239");
   ton.setConnectRequestParameters({state:"ready",value:{tonProof:r.data.payload}});
   setDiagnostic("挑战已生成，尚未收到钱包连接回执");
   if(preferred)await ton.openSingleWalletModal(preferred);else await ton.openModal();
  }catch(e){if(active.current&&g===generation.current){reset();setError(e instanceof Error?e.message:"无法发起钱包登录")}}
  finally{if(g===generation.current)busy.current=false}
 }
 async function verify(p:ProofInput|null=proof.current,otp:string|undefined=code,onlyWallet=false){
  if(verifying.current||!p||(!onlyWallet&&(!otp||!/^\d{6}$/.test(otp))))return;
  verifying.current=true;const g=generation.current;
  setError("");setCode("");setVerifyStep(onlyWallet?"正在验证钱包身份":"正在验证钱包身份及六位验证码");setStage("verify");
  try{
   savePending(null);
   const started=performance.now();
   const invite=activation.current,origin=await readNativeSession();
   const live=()=>active.current&&g===generation.current&&adminWalletCurrent(ton.wallet?.account,p.address);
   if(!live())return;
   const r=await anonymousSupabase.functions.invoke("v4-ops-wallet-login",{body:onlyWallet?(invite?{...p,invitation:invite}:p):{...p,code:otp}});
   if(!active.current||g!==generation.current)return;
   if(r.error){
    let body:unknown=null;
    const context=(r.error as {context?:unknown}).context;
    if(context instanceof Response&&context.status===422){try{body=await context.clone().json()}catch{/* fixed generic fallback */}}
    throw Error(invite?"员工首次激活未完成。请确认邀请仍有效、对应当前钱包，30秒后重新扫码。":onlyWallet?"钱包登录未完成。如为首次员工登录，请前往员工激活入口，输入管理员邀请后重新扫码。":adminWalletLoginError(body));
   }
   if(r.data?.success!==true||(r.data.wallet_only===true)!==onlyWallet||r.data.address!==p.address||typeof r.data.access_token!=="string"||typeof r.data.refresh_token!=="string"||ton.wallet?.account.address!==p.address||ton.wallet?.account.chain!=="-239")throw Error(adminWalletLoginError(null));
   const proofMs=Math.round(performance.now()-started);
   setVerifyStep("身份认证已通过，正在恢复管理会话");
   await exclusiveAdminAuth(live,async()=>{
   const before=await readNativeSession();
   if(!live()||!sameAdminLoginOrigin(origin,before,Date.now()))throw Error("登录会话已变化，请重新连接。");
   const session=await supabase.auth.setSession({access_token:r.data.access_token,refresh_token:r.data.refresh_token});
   const established=session.data.session,scope=adminNativeScope(established,Date.now());
   if(session.error||!established||!scope||session.data.user?.id!==scope.actor)throw Error("正式会话未能建立，请重试。");
   const confirm=()=>requireAdminContinuity(scope,readNativeSession,live,Date.now);
   await confirm();
   // The login endpoint already bound the cryptographically verified proof to
   // this native session. resume_session rechecks the live proof and member;
   // do not repeat a separate wallet_status request on the critical path.
   let fast=false;
   if(onlyWallet){
    // Atomic server bind already opened the scoped session. Check it without a second admission.
    const status=await withAdminReadDeadline(()=>admissionRpc("v4_ops_fast_session_status",established.access_token),8000);
    await confirm();
    if(status.error||status.data?.scoped!==true||status.data?.verified!==true||status.data?.address!==p.address||status.data?.network!=="-239")throw Error("管理授权会话未能确认，请重新连接钱包。");
    fast=true;
   }else{
    const opened=await admissionRpc("v4_ops_resume_session",established.access_token);
    await confirm();
    if(opened.error||opened.data!==true||ton.wallet?.account.address!==p.address||ton.wallet.account.chain!=="-239")throw Error("管理授权会话未能开启，请核对管理员授权。");
    setVerifyStep("正在确认长会话权限");
    const extended=await admissionRpc("v4_ops_fast_session_start",established.access_token);
    await confirm();
    fast=extended.error===null&&extended.data===true;
   }
   console.info("Admin login timing (ms)",{proof:proofMs,session:Math.round(performance.now()-started)-proofMs});
   if(active.current&&g===generation.current&&ton.wallet?.account.address===p.address&&ton.wallet.account.chain==="-239"){const admission={actor:scope.actor,address:p.address,fast,walletOnly:onlyWallet,sessionKey:scope.key,sessionAal:scope.aal};reset();onSuccess?.(admission)}
   });
  }catch(e){if(active.current&&g===generation.current){reset();setError(e instanceof Error?e.message:"登录失败")}}
 }
 if(compact)return <div className="relative shrink-0"><button ref={buttonRef} type="button" disabled={stage!=="idle"} onClick={()=>void scan("")} className={tonConnect}><svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth="1.8" aria-hidden="true"><path d="M3.5 5.2h17L12 20.3 3.5 5.2ZM12 5.2v15.1"/></svg><span translate="no">Connect TON</span></button>{(stage!=="idle"||error)&&<section className="absolute right-0 top-full z-50 mt-2 w-[min(340px,85vw)] space-y-3 rounded-xl border border-[#29323D] bg-[#141A23] p-4 text-sm shadow-xl" aria-label="钱包登录进度">{stage==="scan"&&<><p role="status">{diagnostic}{pendingAt.current>0?" · "+elapsed+" 秒":""}</p><p className="text-xs text-zinc-400">请在钱包确认本次身份签名。</p><button type="button" className="underline" onClick={()=>{ton.closeModal();ton.closeSingleWalletModal();reset()}}>取消连接</button></>}{stage==="code"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void verify()}}><label className="block">现有登录验证（服务端仍要求六位验证码）<input autoFocus className="mt-2 block w-full rounded border border-white/15 bg-[#11151e] p-2" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label><div className="flex gap-2"><button className="rounded bg-sky-700 px-3 py-2 disabled:opacity-50" disabled={code.length!==6}>确认登录</button><button type="button" className="rounded border border-white/15 px-3 py-2" onClick={reset}>取消</button></div></form>}{stage==="verify"&&<p role="status">{verifyStep} · {verifySeconds} 秒</p>}{error&&<><p role="alert" className="text-red-300">{error}</p><button type="button" className="underline" onClick={()=>setError("")}>关闭</button></>}</section>}</div>;
 return <section className="space-y-3">
  {installed.length>0&&<div className="space-y-2"><p className="text-sm font-medium">浏览器钱包快速登录</p>{installed.map(w=><button key={w.appName} type="button" disabled={stage!=="idle"} className="w-full rounded-lg border border-sky-400/50 px-4 py-3 text-sm" onClick={()=>void scan(w.appName)}>{w.name} · 本地连接</button>)}</div>}
  <label className="block text-sm text-zinc-300">员工首次激活（已有授权的员工或管理员无需填写）<input className="mt-1 block w-full rounded-lg border border-white/15 bg-[#11151e] p-2" type="password" autoComplete="off" spellCheck={false} maxLength={36} value={invitation} disabled={stage!=="idle"} onChange={e=>setInvitation(e.target.value)} placeholder="一次性员工邀请编号"/></label>
  <label className="block text-sm text-zinc-300">手机钱包连接方式<select className="mt-1 block w-full rounded-lg border border-white/15 bg-[#11151e] p-2" disabled={stage==="scan"||stage==="verify"||stage==="code"} value={walletChoice} onChange={e=>setWalletChoice(e.target.value)}><option value="">通用钱包选择 / QR</option><option value="tonkeeper">Tonkeeper 专用连接</option><option value="mytonwallet">MyTonWallet 专用连接</option></select></label>
  <button ref={buttonRef} type="button" disabled={stage==="scan"||stage==="verify"||stage==="code"} onClick={()=>void scan()} className={tonConnect+" w-full"}><svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current" strokeWidth="1.8" aria-hidden="true"><path d="M3.5 5.2h17L12 20.3 3.5 5.2ZM12 5.2v15.1"/></svg>{stage==="scan"?"请在钱包中确认…":stage==="verify"?"正在安全登录…":"Connect TON"}</button>
  <p className="text-sm text-zinc-400">使用已授权管理员钱包扫码或手机连接，签名仅验证身份，不转账。</p>
  {stage==="code"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void verify()}}><label className="block text-sm">现有验证器六位验证码<p className="my-1 text-xs text-zinc-400">请使用 Freegment 对应的验证器条目，在新验证码刚生成时输入，避免临近过期。</p><input className="mt-1 block w-full rounded-lg border border-white/15 bg-[#11151e] p-3" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label><button className="w-full rounded-lg bg-white px-4 py-2 text-black disabled:opacity-50" disabled={code.length!==6}>安全登录管理后台</button></form>}
  {stage==="scan"&&<div role="status" className="space-y-2 rounded-lg border border-white/10 p-3 text-sm text-zinc-300"><p>正在等待钱包签名回执。请在手机钱包点击连接并确认身份签名，扫码本身不会完成登录。</p><p className="font-medium">{diagnostic} · {elapsed} 秒</p><p>浏览器钱包状态：{wallet?"已连接":"未连接"}</p>{elapsed>=15&&<p>钱包通信较慢。可取消后选择对应钱包专用连接，或使用上方已安装的浏览器钱包。超过90秒本次挑战不再接受。</p>}<button type="button" className="underline" onClick={()=>{ton.closeModal();ton.closeSingleWalletModal();reset()}}>取消并重新扫码</button></div>}
  {stage==="verify"&&<p role="status" className="text-sm text-zinc-300">{verifyStep} · {verifySeconds} 秒</p>}
  <p className="text-xs text-zinc-500">登录诊断版本：wallet-fast-v2.2</p>
  {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}

 </section>
}
