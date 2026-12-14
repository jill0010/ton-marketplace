import {useAdminWalletConfirmation} from "./useAdminWalletConfirmation";
import {Address} from "@ton/core";
import {useSearchParams} from "react-router-dom";
import {invalidateListedProductsCache} from "../services/products";
import {useEffect,useState} from "react";
import {adminProducts} from "../lib/adminProducts";
import {supabase} from "../lib/supabase";
type ControlState={revision:number;paused:string[];updated_at:string};
type Audit={scope:string;paused:boolean;reason:string;revision:number;created_at:string};
const scopes=[["all","全部 V4 新交易"],["checkout","新增购买"],["listing","新增上架"],["username","用户名"],["phone_number","匿名号码"],["gift","收藏礼物"],["rate","USDT 锚定报价"],["negotiation","商议价格新增付费"]];
export function V4AdminControls(){
 const {walletOnly,confirmWallet}=useAdminWalletConfirmation();
 const [state,setState]=useState<ControlState|null>(null),[audit,setAudit]=useState<Audit[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [params]=useSearchParams();const prefill=params.get("isolateNft")??"";
 const [scope,setScope]=useState(prefill?"item":"all"),[item,setItem]=useState(prefill),[reason,setReason]=useState(""),[confirm,setConfirm]=useState("");
 const [factor,setFactor]=useState(""),[qr,setQr]=useState(""),[code,setCode]=useState(""),[verified,setVerified]=useState(false);
 async function load(){setState(null);const r=await adminProducts({action:"v4-controls"});setState(r.state);setAudit(r.audit);}
 useEffect(()=>{void load().catch(e=>setError(String(e.message??e)));},[]);
 let rawItem="";try{const a=Address.parse(item.trim());if(a.workChain===0)rawItem=a.toRawString().toLowerCase();}catch{/* invalid input */}
 const key=scope==="item"?"item:"+rawItem:scope;
 const paused=state?.paused.includes(key)??false;
 const target=!paused,word=target?"PAUSE":"RESUME";
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");try{await fn()}catch(e){setError(e instanceof Error?e.message:"操作失败")}finally{setBusy(false)}}
 async function prepareMfa(){
  const {data,error}=await supabase.auth.mfa.listFactors();if(error)throw error;
  if(data.totp.length){setFactor(data.totp[0].id);setQr("");return;}
  const enrolled=await supabase.auth.mfa.enroll({factorType:"totp"});if(enrolled.error)throw enrolled.error;
  setFactor(enrolled.data.id);setQr(enrolled.data.totp.qr_code);
 }
 async function verify(){
  const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:factor,code});if(error)throw error;
  setVerified(true);setQr("");setCode("");
 }
 async function change(){
  if(!state||(!walletOnly&&!verified)||confirm!==word||reason.trim().length<5)return;
  const revision=state.revision;setState(null);setConfirm("");setVerified(false);
  try{if(walletOnly)await confirmWallet();await adminProducts({action:"v4-set-control",scope:key,paused:target,reason,revision,requestId:crypto.randomUUID(),confirmation:word});setReason("");invalidateListedProductsCache();}
  finally{await load();}
 }
 return <section className="space-y-4 rounded-2xl border border-amber-400/25 bg-amber-400/[0.04] p-5">
 <h2 className="text-lg font-semibold">V4 紧急控制中心</h2>
 <p className="text-sm text-zinc-400">控制商城 V4 新交易准备入口；指定 NFT 隔离同时阻止新报价并隐藏该 NFT 的出售中商品（安装数据库策略后生效）。不冻结链上合约、不撤销已经发出的钱包请求，不影响已有订单核对及结算。</p>
 {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
 <button disabled={busy} onClick={()=>void run(load)} className="rounded border px-3 py-2 text-sm">刷新控制与审计记录</button>
 <p className="text-sm">状态：{state?state.paused.length?state.paused.join(" · "):"未设置运营暂停（不代表主网已放行）":"未核验，禁止操作"}</p>
 <label className="block text-sm">控制对象<select className="mt-1 w-full rounded bg-zinc-900 p-2" value={scope} onChange={e=>{setScope(e.target.value);setConfirm("");}}>{scopes.map(([v,t])=><option key={v} value={v}>{t}</option>)}<option value="item">指定 NFT</option></select></label>
 {scope==="item"&&<label className="block text-sm">NFT 合约地址（普通或原始格式）<input className="mt-1 w-full rounded bg-zinc-900 p-2" value={item} onChange={e=>{setItem(e.target.value);setConfirm("");}}/></label>}
 <label className="block text-sm">操作原因<input className="mt-1 w-full rounded bg-zinc-900 p-2" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
 {walletOnly?<p className="text-sm">提交操作时由管理钱包完成签名复核。</p>:<div className="space-y-2 rounded border border-white/10 p-3 text-sm">
 <button disabled={busy||!!factor} className="rounded border px-3 py-2" onClick={()=>void run(prepareMfa)}>设置或验证身份验证器</button>
 {qr&&<div><p>使用身份验证器 App 扫描二维码（请勿分享）。</p><img className="mt-2 w-40 bg-white" alt="身份验证器二维码" src={qr}/></div>}
 {factor&&<div className="flex flex-wrap gap-2"><input aria-label="六位验证码" className="rounded bg-zinc-900 p-2" inputMode="numeric" maxLength={6} value={code} onChange={e=>setCode(e.target.value)}/><button disabled={busy||!/^\d{6}$/.test(code)} className="rounded border px-3 py-2" onClick={()=>void run(verify)}>验证</button></div>}
 <p>{verified?"已验证本次操作":"需要双因素验证"}</p></div>}
 <label className="block text-sm">输入 {word} 确认{target?"暂停":"恢复"}<input className="mt-1 w-full rounded bg-zinc-900 p-2" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
 <button disabled={busy||!state||(!walletOnly&&!verified)||confirm!==word||reason.trim().length<5||(scope==="item"&&!/^item:0:[0-9a-f]{64}$/.test(key))} className="rounded bg-amber-500 px-4 py-2 font-semibold text-black disabled:opacity-40" onClick={()=>void run(change)}>{target?"执行暂停":"恢复入口"}</button>
 <h3 className="font-semibold">最近操作记录</h3>
 <div className="space-y-2 text-sm">{audit.map(a=><div key={a.revision} className="rounded border border-white/10 p-2">{a.paused?"暂停":"恢复"} · {a.scope} · {new Date(a.created_at).toLocaleString()}<p className="break-all text-zinc-400">{a.reason}</p></div>)}</div>
 <p className="text-xs text-zinc-500">链上全局暂停及费率操作请使用独立链上管理区；已隔离 NFT 的目录隐藏由数据库策略执行；自动退款重试、VPS 服务控制和管理员交接尚未接入；请通过现有订单中心核查异常，不提供未经验证的资金操作。</p>
 </section>
}
