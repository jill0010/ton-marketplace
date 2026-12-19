import {useAdminSession} from "./AdminSessionProvider";
import {useAdminChannelReview} from "../hooks/useAdminChannelReview";
import {readBoundAdminControls,writeBoundAdminControl} from "../lib/admin-channel-review";
import {adminControlIntent,readAdminControlSnapshot,validAdminMfaCode,type AdminControlSnapshot} from "../lib/admin-operation-scope";
import {Address} from "@ton/core";
import {useSearchParams} from "react-router-dom";
import {invalidateListedProductsCache} from "../services/products";
import {useEffect,useState} from "react";
type ControlState=AdminControlSnapshot;
type Audit={scope:string;paused:boolean;reason:string;revision:number;created_at:string};
const scopes=[["all","全部 V4 新交易"],["checkout","新增购买"],["listing","新增上架"],["username","用户名"],["phone_number","匿名号码"],["gift","收藏礼物"],["rate","USDT 锚定报价"],["negotiation","商议价格新增付费"]];
export function V4AdminControls(){
 const {admission}=useAdminSession(),[params]=useSearchParams();const prefill=params.get("isolateNft")??"";
 if(!admission?.sessionKey)return <p role="status">需要已核验管理会话。</p>;
 return <V4AdminControlsInner key={JSON.stringify([admission.actor,admission.sessionKey,admission.sessionAal,admission.address,admission.walletOnly,prefill])} prefill={prefill}/>;
}
function V4AdminControlsInner({prefill}:{prefill:string}){
 const review=useAdminChannelReview("v4-controls:"+prefill),{walletOnly}=review;
 const [state,setState]=useState<ControlState|null>(null),[audit,setAudit]=useState<Audit[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [scope,setScope]=useState(prefill?"item":"all"),[item,setItem]=useState(prefill),[reason,setReason]=useState(""),[confirm,setConfirm]=useState("");
 const [factor,setFactor]=useState(""),[code,setCode]=useState("");
 async function load(){
  review.snapshot.current=null;setState(null);setAudit([]);setFactor("");setCode("");setConfirm("");
  const c=await review.capture(),r=await readBoundAdminControls(c) as {state?:unknown;audit?:unknown};
  if(!c.live()||!Array.isArray(r.audit))throw Error("控制记录不可用。");
  const next=readAdminControlSnapshot(r.state);review.snapshot.current=c;setState(next);setAudit(r.audit as Audit[]);
 }
 useEffect(()=>{const timer=window.setTimeout(()=>void run(load),0);return()=>window.clearTimeout(timer)},[]);
 let rawItem="";try{const a=Address.parse(item.trim());if(a.workChain===0)rawItem=a.toRawString().toLowerCase();}catch{/* invalid input */}
 const key=scope==="item"?"item:"+rawItem:scope;
 const paused=state?.paused.includes(key)??false;
 const target=!paused,word=target?"PAUSE":"RESUME";
 async function run(fn:()=>Promise<void>){
  const op=review.begin();if(!op)return;setBusy(true);setError("");
  try{await fn()}catch(e){if(op.live()){review.snapshot.current=null;setState(null);setAudit([]);setFactor("");setCode("");setConfirm("");setError(e instanceof Error?e.message:"操作未确认，请刷新。")}}
  finally{if(op.live())setBusy(false);op.finish()}
 }
 async function prepareMfa(){
  const c=review.current(),factor=(await review.reviewFactors(c))[0];
  if(!c.live()||!factor)throw Error("请先在管理员安全验证区绑定验证器，再刷新控制状态。");setFactor(factor.id);
 }
 async function change(){
  if(!state||(!walletOnly&&(!factor||!validAdminMfaCode(code)))||confirm!==word||reason.trim().length<5)return;
  const c=review.current(),intent=adminControlIntent(state,key,reason,confirm,crypto.randomUUID());
  setConfirm("");setState(null);
  await review.reviewWrite(c,factor,code,token=>writeBoundAdminControl(intent,token));
  if(!c.live())throw Error("控制操作结果未知，请重新核对。");
  setReason("");setCode("");invalidateListedProductsCache();await load();
 }
 return <section className="space-y-4 rounded-2xl border border-amber-400/25 bg-amber-400/[0.04] p-5">
 <h2 className="text-lg font-semibold">V4 紧急控制中心</h2>
 <p className="text-sm text-zinc-400">控制商城 V4 新交易准备入口；指定 NFT 隔离同时阻止新报价并隐藏该 NFT 的出售中商品（安装数据库策略后生效）。不冻结链上合约、不撤销已经发出的钱包请求，不影响已有订单核对及结算。</p>
 {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
 <button disabled={busy} onClick={()=>void run(load)} className="rounded border px-3 py-2 text-sm">刷新控制与审计记录</button>
 <p className="text-sm">状态：{state?state.paused.length?state.paused.join(" · "):"未设置运营暂停（不代表主网已放行）":"未核验，禁止操作"}</p>
 <label className="block text-sm">控制对象<select disabled={busy} className="mt-1 w-full rounded bg-zinc-900 p-2" value={scope} onChange={e=>{setScope(e.target.value);setConfirm("");}}>{scopes.map(([v,t])=><option key={v} value={v}>{t}</option>)}<option value="item">指定 NFT</option></select></label>
 {scope==="item"&&<label className="block text-sm">NFT 合约地址（普通或原始格式）<input disabled={busy} className="mt-1 w-full rounded bg-zinc-900 p-2" value={item} onChange={e=>{setItem(e.target.value);setConfirm("");}}/></label>}
 <label className="block text-sm">操作原因<input className="mt-1 w-full rounded bg-zinc-900 p-2" disabled={busy} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 {walletOnly?<p className="text-sm">提交操作时由管理钱包完成签名复核。</p>:<div className="space-y-2 rounded border border-white/10 p-3 text-sm">
 <button disabled={busy||!!factor||!state} className="rounded border px-3 py-2" onClick={()=>void run(prepareMfa)}>使用已绑定验证器</button>
 {factor&&<input aria-label="六位验证码" disabled={busy} className="rounded bg-zinc-900 p-2" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/>}
 <p>提交时执行二次验证。AAL升级后须重新读取控制状态并确认操作。</p></div>}
 <label className="block text-sm">输入 {word} 确认{target?"暂停":"恢复"}<input className="mt-1 w-full rounded bg-zinc-900 p-2" disabled={busy} value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
 <button disabled={busy||!state||(!walletOnly&&(!factor||!validAdminMfaCode(code)))||confirm!==word||reason.trim().length<5||(scope==="item"&&!/^item:0:[0-9a-f]{64}$/.test(key))} className="rounded bg-amber-500 px-4 py-2 font-semibold text-black disabled:opacity-40" onClick={()=>void run(change)}>{target?"执行暂停":"恢复入口"}</button>
 <h3 className="font-semibold">最近操作记录</h3>
 <div className="space-y-2 text-sm">{audit.map(a=><div key={a.revision} className="rounded border border-white/10 p-2">{a.paused?"暂停":"恢复"} · {a.scope} · {new Date(a.created_at).toLocaleString()}<p className="break-all text-zinc-400">{a.reason}</p></div>)}</div>
 <p className="text-xs text-zinc-500">链上全局暂停及费率操作请使用独立链上管理区；已隔离 NFT 的目录隐藏由数据库策略执行；自动退款重试、VPS 服务控制和管理员交接尚未接入；请通过现有订单中心核查异常，不提供未经验证的资金操作。</p>
 </section>
}
