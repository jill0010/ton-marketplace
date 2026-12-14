import {useAdminWalletConfirmation} from "./useAdminWalletConfirmation";
import {useEffect,useState} from "react";
import {supabase} from "../lib/supabase";
import {tonAmount} from "../lib/offchain-market";
type Policy={min_price_nano:string;fee_bps:number;revision:string};
type Audit={request_id:string;reason:string;created_at:string;new_policy:Policy};
const btn="rounded border border-white/20 px-3 py-2 text-sm disabled:opacity-40";
const field="w-full rounded bg-white/5 p-2 text-sm";
function nano(s:string){if(!/^\d{1,9}(?:\.\d{1,9})?$/.test(s))return null;const [a,b=""]=s.split(".");const n=BigInt(a)*1000000000n+BigInt(b.padEnd(9,"0"));return n>0n&&n<=999999999999999999n?n.toString():null;}
export function ChannelTradePolicy(){
 const {walletOnly,confirmWallet}=useAdminWalletConfirmation();
 const [policy,setPolicy]=useState<Policy|null>(null),[audit,setAudit]=useState<Audit[]>([]),[price,setPrice]=useState(""),[fee,setFee]=useState("0"),[reason,setReason]=useState(""),[factor,setFactor]=useState(""),[code,setCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[msg,setMsg]=useState("");
 async function load(){setPolicy(null);const r=await supabase.rpc("v4_channel_admin_trade_snapshot");if(r.error||!r.data?.policy)throw Error(r.error?.message??"配置不可用");const p=r.data.policy as Policy;setPolicy(p);setPrice(tonAmount(p.min_price_nano));setFee(String(p.fee_bps/100));setAudit(r.data.audit??[]);}
 useEffect(()=>{void load().catch(e=>setError(String(e.message??e)));},[]);
 async function run(fn:()=>Promise<void>){setBusy(true);setError("");setMsg("");try{await fn();}catch(e){setError(e instanceof Error?e.message:"操作失败");}finally{setBusy(false);}}
 async function prepare(){const r=await supabase.auth.mfa.listFactors();if(r.error)throw r.error;const f=r.data.totp.find(x=>x.status==="verified");if(!f)throw Error("请先绑定管理员验证器");setFactor(f.id);}
 const min=nano(price.trim()),bps=Math.round(Number(fee)*100),validFee=/^\d(?:\.\d{1,2})?$/.test(fee)&&bps>=0&&bps<=500;
 async function save(){if(!policy||!min||!validFee||!window.confirm("确认修改新预订单参数？既有订单和独立测试网订单不变。"))return;if(walletOnly){await confirmWallet()}else{const v=await supabase.auth.mfa.challengeAndVerify({factorId:factor,code});setCode("");if(v.error)throw v.error;}const r=await supabase.rpc("v4_channel_admin_set_trade_policy",{p_min:min,p_fee:bps,p_revision:policy.revision,p_reason:reason.trim(),p_request:crypto.randomUUID()});if(r.error||r.data!==true)throw Error(r.error?.message??"结果未知，请刷新核验");setReason("");await load();setMsg("已保存，新公开预订单使用新规则。");}
 return <section className="space-y-3 rounded-xl border border-white/10 p-4"><h2 className="font-semibold">频道交易参数</h2><p className="text-sm text-zinc-400">最低售价限制新上架及新预订，低于门槛的在售商品暂不显示。手续费固定在新公开预订单中，默认 0%，范围 0–5%；实际收费结算尚未开放。独立测试网及已有订单维持原费率，预留金保持 0.2 TON。</p>
 <button className={btn} disabled={busy} onClick={()=>void run(load)}>刷新交易参数</button>{policy&&<><label className="block text-sm">最低售价（TON）<input className={field} value={price} inputMode="decimal" disabled={busy} onChange={e=>setPrice(e.target.value)}/></label><label className="block text-sm">成交手续费（%）<input className={field} value={fee} inputMode="decimal" disabled={busy} onChange={e=>setFee(e.target.value)}/></label><textarea className={field} aria-label="配置原因" value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)} placeholder="填写修改原因"/>{walletOnly?<p className="text-xs text-zinc-400">提交时使用管理钱包签名复核。</p>:<><button className={btn} disabled={busy||!!factor} onClick={()=>void run(prepare)}>使用已绑定双因素验证器</button><input className={field} aria-label="六位验证码" autoComplete="one-time-code" inputMode="numeric" maxLength={6} disabled={busy||!factor} value={code} onChange={e=>setCode(e.target.value)}/></>}<button className={btn} disabled={busy||!min||!validFee||reason.trim().length<5||(!walletOnly&&(!factor||!/^\d{6}$/.test(code)))} onClick={()=>void run(save)}>保存交易参数</button></>}{error&&<p role="alert" className="text-red-300 text-sm">{error}</p>}{msg&&<p role="status" className="text-emerald-300 text-sm">{msg}</p>}
 <details><summary className="text-sm">交易参数审计</summary>{audit.map(a=><p key={a.request_id} className="text-sm break-words">{new Date(a.created_at).toLocaleString()} · {tonAmount(a.new_policy.min_price_nano)} TON · {a.new_policy.fee_bps/100}% · {a.reason}</p>)}</details></section>;
}
