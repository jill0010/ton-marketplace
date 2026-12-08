import {V4NegotiationIncentives} from "./V4NegotiationIncentives";
import {useState} from "react";
import {adminProducts} from "../lib/adminProducts";
type Order={id:string;product_id:string;buyer_raw:string;state:string;created_at:string;expires_at:string;paid_at:string|null;tx_hash:string|null};
type Summary={paid:number;pending:number;review:number;expired:number;grossTon:string;orders:Order[]};
export function V4NegotiationAdmin(){
 const [data,setData]=useState<Summary|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState("all");
 async function load(){if(busy)return;setBusy(true);setError("");setData(null);try{setData(await adminProducts({action:"v4-negotiation-overview",status}));}catch(e){setError(e instanceof Error?e.message:"查询失败");}finally{setBusy(false);}}
 return <><section className="space-y-3 rounded-2xl border border-white/10 p-5"><h2 className="text-lg font-semibold">商议价格服务收入</h2>
 <p className="text-sm text-zinc-400">仅统计经链上凭证确认的 1 TON 服务订单毛收入，不是钱包净余额。紧急控制中心可暂停新增付费，不影响已付费买家查询。</p>
 <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">{[["确认毛收入",data?data.grossTon+" TON":"—"],["已解锁",data?.paid??"—"],["待确认",data?.pending??"—"],["超时待核查 / 人工复核",data?(data.expired+" / "+data.review):"—"]].map(([k,v])=><div key={k} className="rounded border border-white/10 p-3"><p className="text-zinc-400">{k}</p><p className="mt-1 font-semibold">{v}</p></div>)}</div>
 <select aria-label="订单状态" value={status} onChange={e=>setStatus(e.target.value)} className="rounded bg-zinc-900 p-2 text-sm"><option value="all">全部</option><option value="paid">已确认</option><option value="pending">待核查</option><option value="review">人工复核</option></select>
 <button disabled={busy} onClick={()=>void load()} className="ml-2 rounded border px-3 py-2 text-sm">查询最近 100 笔订单</button>
 {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
 {data?.orders.map(o=><article key={o.id} className="break-all rounded border border-white/10 p-3 text-xs"><p>订单：{o.id} · {o.state==="pending"&&Date.parse(o.expires_at)<Date.now()?"超时待核查":o.state}</p><p>商品：{o.product_id}</p><p>买家：{o.buyer_raw}</p><p>收款交易：{o.tx_hash??"未确认"}</p><p>创建：{new Date(o.created_at).toLocaleString()}</p></article>)}
 <p className="text-xs text-zinc-500">超时不表示未付款；不允许直接手工标为已支付或重新收费。</p></section><V4NegotiationIncentives/></>
}
