import {useRef,useState} from "react";
import {Address} from "@ton/core";
import {useAdminSession} from "./AdminSessionProvider";
import {useAdminChannelReview} from "../hooks/useAdminChannelReview";
import type {AdminReviewContext} from "./useAdminWalletConfirmation";
import {supabase} from "../lib/supabase";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";
import {runBoundAdmin} from "../lib/admin-operation-scope";
import {v4AdminReadOnlyAction} from "../../supabase/functions/_shared/v4-admin-chain-policy";
type ChainState={owner:string;marketplace:string;escrow:string;purchase:number;intake:number;fee:number;rateMicros:string;rateExpiresAt:number;rateObservedAt:number;oracle:string|null;observedAt:string};
type Custody={escrowId:string;status:number;productId:string;seller:string;nft:string;custodyVerified:boolean;returnEligible:boolean};
type Observation={record:Custody|null;quarantinedSeller:string|null};
const statusLabels:Record<number,string>={0:"待托管",1:"已托管",2:"交付中",3:"已交付",4:"退款中",5:"已退回",7:"待登记",8:"未登记退回中",9:"待退回"};
function raw(value:unknown){if(typeof value!=="string")throw Error("地址无效");const a=Address.parse(value);if(a.workChain!==0)throw Error("地址网络无效");return a.toRawString()}
async function call(c:AdminReviewContext,body:Record<string,unknown>){
 if(!v4AdminReadOnlyAction(body.action))throw Error("NO_GO: 仅允许只读核查");
 return runBoundAdmin(c.expected,async()=>{const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);if(r.error)throw r.error;return r.data.session},c.live,Date.now,async token=>{
  const r=await fetch(import.meta.env.VITE_SUPABASE_URL+"/functions/v1/marketplace-v2-state",{method:"POST",redirect:"error",headers:{apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  const data=await r.json();
  if(!r.ok||data?.success!==true||data.mayBroadcast!==false)throw Error("只读链上状态未确认");
  return data;
 });
}
export function V4ChainAdminControls(){
 const {admission}=useAdminSession();
 if(!admission?.sessionKey)return <p role="status">需要已核验管理会话。</p>;
 return <ReadOnlyChainAdmin key={JSON.stringify([admission.actor,admission.sessionKey,admission.sessionAal,admission.address,admission.walletOnly])}/>;
}
function ReadOnlyChainAdmin(){
 const review=useAdminChannelReview("v4-chain-read-only");
 const [state,setState]=useState<ChainState|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [item,setItem]=useState(""),[observation,setObservation]=useState<Observation|null>(null);
 const itemRef=useRef("");
 async function run(kind:"state"|"custody"){
  const op=review.begin();if(!op)return;
  setBusy(true);setError("");setObservation(null);if(kind==="state")setState(null);
  try{
   const requested=kind==="custody"?raw(itemRef.current.trim()):null,c=await review.capture();
   const live=()=>c.live()&&op.live()&&(requested===null||raw(itemRef.current.trim())===requested);
   const data=await call({...c,live},requested===null?{action:"v4-admin-chain-state"}:{action:"v4-admin-custody",item:requested});
   if(!live())throw Error("核查对象已变化");
   if(requested===null){
    const s=data.state as ChainState|null;
    if(!s||![0,1].includes(s.purchase)||![0,1].includes(s.intake)||!Number.isSafeInteger(s.fee)||s.fee<0||s.fee>500||typeof s.rateMicros!=="string"||!/^\d{1,10}$/.test(s.rateMicros)||!Number.isSafeInteger(s.rateExpiresAt)||!Number.isFinite(Date.parse(s.observedAt)))throw Error("链上状态格式无效");
    raw(s.owner);raw(s.marketplace);raw(s.escrow);if(s.oracle!==null)raw(s.oracle);
    setState(s);
   }else{
    const r=data.record as Custody|null;
    if(r!==null){
     if(!r||raw(r.nft)!==requested||!/^\d+$/.test(r.escrowId)||!/^\d+$/.test(r.productId)||!Number.isSafeInteger(r.status)||typeof r.custodyVerified!=="boolean"||typeof r.returnEligible!=="boolean")throw Error("托管核查对象不匹配");
     raw(r.seller);
    }
    if(data.quarantinedSeller!==null)raw(data.quarantinedSeller);
    setObservation({record:r,quarantinedSeller:data.quarantinedSeller});
   }
  }catch(e){if(op.live()){setState(null);setObservation(null);setError(e instanceof Error?e.message:"核查未确认")}}
  finally{if(op.live())setBusy(false);op.finish()}
 }
 const record=observation?.record;
 return <section className="space-y-4 rounded-2xl border border-white/10 p-5">
 <h2 className="text-lg font-semibold">V4 链上管理与手续费 · 只读核查</h2>
 <p role="status" className="text-sm text-amber-200">NO_GO：暂停或恢复链上购买及上架、修改手续费、汇率发布和 NFT 退回均未放行。只允许核查，不生成钱包交易请求。</p>
 <button className="rounded border px-3 py-2 text-sm" disabled={busy} onClick={()=>void run("state")}>读取最新链上状态</button>
 {error&&<p role="alert" className="text-red-300 text-sm">{error}</p>}
 {state?<div className="grid gap-2 sm:grid-cols-2 text-sm"><p>购买：{state.purchase?"暂停":"未暂停"}</p><p>上架：{state.intake?"暂停":"未暂停"}</p><p>手续费：{(state.fee/100).toFixed(2)}%</p><p>USDT 汇率：{state.rateMicros==="0"||state.rateExpiresAt<=Date.now()/1000?"无有效报价":(Number(state.rateMicros)/1000000).toFixed(6)+" USDT/TON"}</p><p className="sm:col-span-2 break-all text-zinc-400">所有者：{state.owner} · 观察时间 {new Date(state.observedAt).toLocaleString()}（非最终性证明）</p><p className="sm:col-span-2 break-all">合约指定 Oracle：{state.oracle??"未配置"}</p></div>:<p className="text-sm text-zinc-400">尚未取得已核验的 V4 主网状态。</p>}
 <div className="border-t border-white/10 pt-4 space-y-2"><h3 className="font-semibold">异常 NFT 托管查询</h3>
 <p className="text-sm text-zinc-400">观察托管及未登记隔离记录，不改变资产或订单状态。</p>
 <input aria-label="NFT 地址" placeholder="NFT 合约地址" className="w-full rounded bg-zinc-900 p-2 text-sm" value={item} disabled={busy} onChange={e=>{itemRef.current=e.target.value;setItem(e.target.value);setObservation(null)}}/>
 <button className="rounded border px-3 py-2 text-sm" disabled={busy||!item.trim()} onClick={()=>void run("custody")}>查询托管记录</button>
 {observation&&(record?<div className="break-all text-sm"><p>托管编号：{record.escrowId} · 商品编号：{record.productId}</p><p>状态：{statusLabels[record.status]??"未知状态"}</p><p>原所有者：{record.seller}</p><p>当前托管所有权：{record.custodyVerified?"已观察到托管持有":"未确认（不代表已退回）"}</p><p>{record.returnEligible?"观察到候选退回条件；退回操作仍被 NO_GO 阻断。":"当前未观察到退回条件。"}</p></div>:<p className="break-all text-sm">{observation.quarantinedSeller?"未登记隔离通知记录的申报原所有者："+observation.quarantinedSeller+"（尚未认证 NFT 身份，仅供人工复核）":"未查询到活动托管或隔离通知记录，不代表 NFT 已退回。"}</p>)}</div>
 </section>
}
