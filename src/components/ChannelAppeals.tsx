import {useAdminSession} from "./AdminSessionProvider";
import {useAdminChannelReview} from "../hooks/useAdminChannelReview";
import {readChannelReview,writeChannelReview} from "../lib/admin-channel-review";
import {useEffect,useRef,useState} from "react";
import {callTelegramPage,type ChannelAppeal} from "../lib/telegram-login";
import {useTelegramChildFence,type TelegramChildScope} from "../hooks/useTelegramChildFence";
import {useLanguage} from "../lib/useLanguage";
const btn="rounded border border-white/20 px-3 py-2 text-sm disabled:opacity-40";
async function jpeg(file:File):Promise<string>{
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5000000)throw Error("Choose a JPG, PNG or WebP image under 5 MB.");
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>25000000)throw Error("Image dimensions too large.");
  const canvas=document.createElement("canvas"),scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d");if(!ctx)throw Error("Image unavailable");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const q of [.8,.6,.4,.25]){
   const data=canvas.toDataURL("image/jpeg",q).split(",")[1];if(data&&data.length<=240000)return data;
  }
  throw Error("Image too large after compression.");
 }finally{bitmap.close();}
}
function Evidence({a}:{a:ChannelAppeal}){
 return <div className="space-y-2 rounded border border-white/10 p-3 text-sm"><p className="text-xs text-zinc-400">{a.side} · {new Date(a.created_at).toLocaleString()}</p><p className="whitespace-pre-wrap break-words">{a.message}</p>{a.image_base64&&<img alt="Submitted image evidence" className="max-h-80 max-w-full rounded object-contain" src={"data:image/jpeg;base64,"+a.image_base64}/>}<p className="text-xs text-zinc-400">{a.outcome? (a.outcome==="accepted"?"Accepted / 已受理":"Rejected / 已驳回"):"Pending review / 等待审核"}</p>{a.decision_message&&<p className="whitespace-pre-wrap break-words">{a.decision_message}</p>}</div>;
}
export function ChannelCustomerAppeals({orderId,scopeKey,isScopeCurrent}:{orderId:string}&TelegramChildScope){
 const {t}=useLanguage();const [open,setOpen]=useState(false),[rows,setRows]=useState<ChannelAppeal[]>([]),[message,setMessage]=useState(""),[image,setImage]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const request=useRef<string|null>(null),fence=useTelegramChildFence(scopeKey,isScopeCurrent);
 async function load(live:()=>boolean){const {value:r}=await callTelegramPage({action:"my-offchain-appeals",order_id:orderId},scopeKey,live);if(!live())return;if(!r.available||!Array.isArray(r.appeals))throw Error("Appeals unavailable");setRows(r.appeals);}
 async function run(fn:(live:()=>boolean)=>Promise<void>){const op=fence.begin();if(!op)return;setBusy(true);setError("");try{await fn(op.live);}catch(e){if(op.live()){setRows([]);setError(e instanceof Error?e.message:t("Please retry.","请重试。"));}}finally{if(op.live())setBusy(false);op.finish();}}
 async function submit(live:()=>boolean){request.current??=crypto.randomUUID();await callTelegramPage({action:"submit-offchain-appeal",order_id:orderId,request_id:request.current,message:message.trim(),image},scopeKey,live);if(!live())return;request.current=null;setMessage("");setImage(null);await load(live);}
 return <div className="space-y-2 border-t border-white/10 pt-2"><button className={btn} disabled={busy} onClick={()=>{if(open){setOpen(false);setRows([]);}else{setOpen(true);void run(load);}}}>{open?t("Close appeals","关闭申诉"):t("Appeal / evidence","申诉 / 提交证据")}</button>{open&&<div className="space-y-2"><p className="text-xs text-zinc-400">{t("Only your own submissions are shown. An appeal does not stop or authorize a payment. Do not include passwords or private keys.","仅显示本人提交的证据。申诉不会暂停或授权资金操作，请勿提交密码或私钥。")}</p>{rows.map(a=><Evidence key={a.id} a={a}/>)}{rows.length<3&&<><textarea aria-label="Appeal message" className="w-full rounded bg-white/5 p-2" maxLength={2000} disabled={busy} value={message} onChange={e=>{request.current=null;setMessage(e.target.value);}} placeholder={t("Explain the problem","说明问题")}/><input key={image?"selected":"empty"} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const file=e.target.files?.[0];request.current=null;setImage(null);if(file)void run(async live=>{const value=await jpeg(file);if(live())setImage(value);});}}/>{image&&<div><img alt="Evidence preview" className="max-h-40" src={"data:image/jpeg;base64,"+image}/><button className={btn} disabled={busy} onClick={()=>{request.current=null;setImage(null);}}>{t("Remove image","删除图片")}</button></div>}<button className={btn} disabled={busy||message.trim().length<5} onClick={()=>void run(submit)}>{t("Submit appeal","提交申诉")}</button></>}</div>}{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}</div>;
}
export function ChannelAdminAppeals({orderId}:{orderId:string}){
 const {admission}=useAdminSession();
 if(!admission?.sessionKey)return null;
 return <ChannelAdminAppealsInner key={JSON.stringify([orderId,admission.actor,admission.sessionKey,admission.sessionAal,admission.address,admission.walletOnly])} orderId={orderId}/>;
}
function ChannelAdminAppealsInner({orderId}:{orderId:string}){
 const review=useAdminChannelReview(orderId),{walletOnly}=review;
 const [rows,setRows]=useState<ChannelAppeal[]>([]),[selected,setSelected]=useState(""),[outcome,setOutcome]=useState("accepted"),[message,setMessage]=useState(""),[factor,setFactor]=useState(""),[code,setCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const request=useRef<string|null>(null);
 async function load(){
  review.snapshot.current=null;
  const c=await review.capture(),r=await readChannelReview(c,"v4_channel_admin_appeals",orderId);
  if(!c.live()||!Array.isArray(r))throw Error("读取失败");
  review.snapshot.current=c;setRows(r as ChannelAppeal[]);setSelected("");setFactor("");setCode("");setMessage("");request.current=null;
 }
 useEffect(()=>{const timer=window.setTimeout(()=>void run(load),0);return()=>window.clearTimeout(timer)},[orderId]);
 async function run(fn:()=>Promise<void>){const op=review.begin();if(!op)return;setBusy(true);setError("");try{await fn()}catch(e){if(op.live()){review.snapshot.current=null;setRows([]);setSelected("");setFactor("");setCode("");setMessage("");request.current=null;setError(e instanceof Error?e.message:"操作未确认，请刷新核对。")}}finally{if(op.live())setBusy(false);op.finish()}}
 async function bind(){const c=review.current(),f=(await review.reviewFactors(c))[0];if(!c.live()||!f)throw Error("请先绑定管理员验证器");setFactor(f.id);}
 async function decide(){
  if(!rows.some(a=>a.id===selected&&!a.outcome)||!window.confirm("确认仅登记申诉受理或驳回结果？不会执行资金操作。"))return;
  const c=review.current();request.current??=crypto.randomUUID();
  const args=Object.freeze({p_order:orderId,p_appeal:selected,p_request:request.current,p_outcome:outcome,p_message:message.trim()});
  const result=await review.reviewWrite(c,factor,code,token=>writeChannelReview("v4_channel_admin_decide_appeal",args,token));
  if(!c.live()||result!==true)throw Error("结果未知，请刷新核对。");
  setCode("");request.current=null;setSelected("");setMessage("");await load();
 }
 return <section className="space-y-2 rounded border border-white/10 p-3"><h3 className="font-semibold">客户申诉及证据</h3><p className="text-xs text-zinc-400">受理或驳回仅记录审核结果，不代表资金裁决。审核说明仅申诉提交者可见。</p><button className={btn} disabled={busy} onClick={()=>void run(load)}>刷新申诉</button>{rows.map(a=><div key={a.id}><Evidence a={a}/>{!a.outcome&&<button className={btn} disabled={busy} onClick={()=>{request.current=null;setSelected(a.id);setMessage("");}}>处理此申诉</button>}</div>)}{!rows.length&&!error&&<p className="text-sm text-zinc-400">暂无申诉</p>}{selected&&<div className="space-y-2"><select className="w-full rounded bg-zinc-900 p-2" value={outcome} disabled={busy} onChange={e=>{request.current=null;setOutcome(e.target.value);}}><option value="accepted">受理</option><option value="rejected">驳回</option></select><textarea aria-label="审核说明" className="w-full rounded bg-white/5 p-2" value={message} disabled={busy} maxLength={2000} onChange={e=>{request.current=null;setMessage(e.target.value);}} placeholder="向申诉提交者说明审核结果"/>{walletOnly?<p className="text-xs text-zinc-400">提交时使用管理钱包签名复核。</p>:<><button className={btn} disabled={busy||!!factor} onClick={()=>void run(bind)}>使用已绑定验证器</button><input aria-label="六位验证码" className="w-full rounded bg-white/5 p-2" inputMode="numeric" maxLength={6} value={code} disabled={busy||!factor} onChange={e=>setCode(e.target.value)}/></>}<button className={btn} disabled={busy||(!walletOnly&&(!factor||!/^(\d{6})$/.test(code)))||message.trim().length<5} onClick={()=>void run(decide)}>保存审核结果</button></div>}{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}</section>;
}
