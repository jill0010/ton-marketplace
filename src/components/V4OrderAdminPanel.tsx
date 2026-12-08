import {useRef,useState} from "react";
import {supabase} from "../lib/supabase";
type Order={id:string;chain_order_id:string|number;chain_product_id:string|number;buyer_wallet_raw:string;seller_wallet_raw:string;nft_item_raw:string;payment_state:string;nft_delivery_state:string;reserve_state:string;settlement_state:string;payment_tx_hash:string|null;last_observed_at:string|null};
type Scan={last_success_at:string;scanned:number;found:number;persisted:number};
async function invoke(name:string,body:Record<string,unknown>){
 const {data,error}=await supabase.functions.invoke(name,{body});
 if(error){let message=error.message;try{const ctx=(error as {context?:Response}).context;if(ctx){const detail=await ctx.clone().json();if(typeof detail?.error==="string")message=detail.error;}}catch{/* retain message */}throw Error(message);}
 if(data?.success!==true)throw Error(data?.error??"请求失败");return data;
}
export function V4OrderAdminPanel(){
 const [configured,setConfigured]=useState<boolean|null>(null),[orders,setOrders]=useState<Order[]>([]),[scan,setScan]=useState<Scan|null>(null),[scanAvailable,setScanAvailable]=useState(false);
 const [search,setSearch]=useState(""),[selected,setSelected]=useState<Order|null>(null),[reason,setReason]=useState(""),[otp,setOtp]=useState(""),[message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError("");setMessage("");try{await fn();}catch(e){setError(e instanceof Error?e.message:"操作失败");}finally{lock.current=false;setBusy(false);}}
 async function load(){setConfigured(null);setOrders([]);setScan(null);setScanAvailable(false);const r=await invoke("admin-marketplace-orders",{chain_version:"v4-mainnet",limit:100});setConfigured(r.configured===true);setOrders(r.orders??[]);setScan(r.scan??null);setScanAvailable(r.scanAvailable===true);}
 async function reobserve(){
  if(!selected||reason.trim().length<5||!/^\d{6}$/.test(otp))throw Error("需要原因与双因素验证");
  const {data,error}=await supabase.auth.mfa.listFactors();if(error)throw error;if(!data.totp.length)throw Error("请先设置管理员双因素验证");
  const verified=await supabase.auth.mfa.challengeAndVerify({factorId:data.totp[0].id,code:otp});setOtp("");if(verified.error)throw verified.error;
  const r=await invoke("admin-reconcile-v3-mainnet-orders",{chain_version:"v4-mainnet",mode:"admin_reobserve",order_id:selected.id,reason,request_id:crypto.randomUUID()});
  if(r.maySign!==false||r.mayBroadcast!==false)throw Error("响应超出只读核验范围");
  setSelected(null);setReason("");await load();setMessage("核验完成：查得证据 "+String(r.found)+"，持久化 "+String(r.persisted)+"。不是资金重试或最终性确认。");
 }
 const term=search.trim().toLowerCase(),visible=orders.filter(o=>[o.id,String(o.chain_order_id),String(o.chain_product_id),o.buyer_wallet_raw,o.seller_wallet_raw,o.nft_item_raw,o.payment_tx_hash??""].some(v=>v.toLowerCase().includes(term)));
 return <section className="space-y-4 rounded-2xl border border-sky-400/20 p-5">
 <h2 className="text-lg font-semibold">V4 主网订单与观察服务</h2>
 <p className="text-sm text-zinc-400">独立 V4 合约范围；订单镜像非最终性证据。重新核查只读取链上并保存观察记录，不会重复付款、退款、签名或发送交易。</p>
 <button disabled={busy} className="rounded border px-3 py-2 text-sm" onClick={()=>void run(load)}>读取 V4 订单及观察状态</button>
 {configured===false&&<p className="text-sm text-zinc-400">尚未配置最终 V4 主网绑定。</p>}
 {configured&&<div className="space-y-3"><p className="text-sm">最近成功的自动观察接口扫描：{scan?new Date(scan.last_success_at).toLocaleString()+" · 核查 "+scan.scanned+" 笔 · 匹配 "+scan.found+" 笔":scanAvailable?"尚无记录":"遥测不可用"}。此记录不代表 VPS、签名器或结算服务在线。</p>
 <input className="w-full rounded bg-zinc-900 p-2 text-sm" placeholder="搜索最近 100 笔 V4 订单" value={search} onChange={e=>setSearch(e.target.value)}/>
 {visible.map(o=><article className="space-y-2 rounded border border-white/10 p-3 text-sm break-all" key={o.id}><p>订单 #{o.chain_order_id} · 商品 #{o.chain_product_id}</p><p className="text-zinc-400">付款：{o.payment_state} · 交付：{o.nft_delivery_state} · 预留金：{o.reserve_state} · 结算：{o.settlement_state}</p><p>NFT：{o.nft_item_raw}</p><p>最近观察：{o.last_observed_at?new Date(o.last_observed_at).toLocaleString():"无"}</p><button className="rounded border px-2 py-1 disabled:opacity-40" disabled={busy||!["unverified","observed","finalized"].includes(o.payment_state)} onClick={()=>{setSelected(o);setReason("");setOtp("");}}>重新核查链上证据</button></article>)}
 {visible.length===0&&<p className="text-sm text-zinc-400">没有匹配的 V4 主网订单。</p>}</div>}
 {selected&&<div className="space-y-2 rounded border border-amber-400/30 p-3 text-sm"><p>重新核查订单 #{selected.chain_order_id}</p><input className="w-full rounded bg-zinc-900 p-2" placeholder="核查原因" value={reason} maxLength={500} onChange={e=>setReason(e.target.value)}/><input className="w-full rounded bg-zinc-900 p-2" placeholder="六位身份验证器验证码" value={otp} inputMode="numeric" maxLength={6} onChange={e=>setOtp(e.target.value)}/><button className="rounded border px-3 py-2 disabled:opacity-40" disabled={busy||reason.trim().length<5||!/^\d{6}$/.test(otp)} onClick={()=>void run(reobserve)}>执行核查</button><button disabled={busy} className="ml-2 rounded border px-3 py-2" onClick={()=>setSelected(null)}>取消</button></div>}
 {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}{message&&<p role="status" className="text-sm text-sky-200">{message}</p>}
 </section>
}
