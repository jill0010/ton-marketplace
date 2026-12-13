import {useEffect,useRef,useState} from "react";
import {supabase} from "../lib/supabase";

const events:Record<string,string>={verified_new_customer:"新人有效身份验证",first_listing:"首次有效上架",first_settled_sale:"首次真实成交",product_promotion:"商品推广",premium_paid:"Premium 实际购买",ads_valid_spend:"Ads 有效消费",ads_first_deposit:"Ads 首次充值"};
const rewards:Record<string,string>={ton:"TON 奖励",ads_credit:"Ads 广告金"};
const beneficiaries:Record<string,string>={inviter:"邀请人",invitee:"被邀请人",promoter:"推广者"};
type Campaign={id:string;title:string;event_kind:string;reward_kind:string;beneficiary:string;reward_nano:string;budget_nano:string;per_customer_limit:number;starts_at:string;ends_at:string;review_days:number;attribution_days:number;state:string;revision:number};
type Snapshot={policy:{capture_enabled:boolean;revision:number};campaigns:Campaign[];referral_codes:number;attributions:number;reward_execution_enabled:false};
const btn="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40";
const inp="w-full rounded-lg border border-white/15 bg-[#11151e] p-2";
function nano(value:string){if(!/^[0-9]{1,10}(?:\.[0-9]{1,9})?$/.test(value))throw Error("金额最多九位小数");const [w,f=""]=value.split(".");const n=BigInt(w)*1000000000n+BigInt(f.padEnd(9,"0"));if(n<=0n||n>9223372036854775807n)throw Error("金额超出范围");return n.toString()}
function display(v:string){if(!/^[0-9]+$/.test(String(v)))return "—";const n=BigInt(v),f=(n%1000000000n).toString().padStart(9,"0").replace(/0+$/,"");return (n/1000000000n).toString()+(f?"."+f:"")}
async function rpc(name:string,args:Record<string,unknown>={}){const {data,error}=await supabase.rpc(name,args);if(error)throw Error(error.message);return data}
export function GrowthCenter({root,canEdit}:{root:boolean;canEdit:boolean}){
 const [claims,setClaims]=useState<{execution_enabled:boolean;claims:{id:string;campaign_id:string;source_kind:string;source_id:string;amount_nano:string;state:string;revision:number;review_after:string}[];budgets:{id:string;budget_nano:string;reserved_nano:string}[]}|null>(null),[source,setSource]=useState(""),[campaign,setCampaign]=useState("");
 const [s,setS]=useState<Snapshot|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const [title,setTitle]=useState(""),[event,setEvent]=useState("verified_new_customer"),[reward,setReward]=useState("ton"),[beneficiary,setBeneficiary]=useState("inviter"),[amount,setAmount]=useState(""),[budget,setBudget]=useState(""),[start,setStart]=useState(""),[end,setEnd]=useState(""),[limit,setLimit]=useState("1"),[review,setReview]=useState("7"),[windowDays,setWindowDays]=useState("30"),[reason,setReason]=useState("");
 const locked=useRef(false);
 const [credit,setCredit]=useState<{policy:{ads_enabled:boolean;ton_enabled:boolean;withdrawal_enabled:boolean;min_nano:string;max_nano:string;daily_limit:number};withdrawals:{id:string;wallet:string;amount_nano:string;state:string;revision:number;created_at:string}[]}|null>(null);
 async function refresh(){try{setS(await rpc("v4_ops_growth_snapshot") as Snapshot);setError("");if(root){try{setClaims(await rpc("v4_ops_growth_rewards_snapshot"))}catch{setClaims(null)}try{setCredit(await rpc("v4_ops_growth_credit_snapshot"))}catch{setCredit(null)}}}catch(e){setS(null);setError(e instanceof Error?e.message:"推广中心暂不可用")}}
 useEffect(()=>{void refresh()},[]);
 async function action(kind:"create"|"policy"){
  if(locked.current||!s||reason.trim().length<5)return;
  if(kind==="policy"&&(!root||!window.confirm(s.policy.capture_enabled?"确认暂停新的推广归因？":"仅开放身份验证后的推广归因，不发放任何奖励。确认？")))return;
  locked.current=true;setBusy(true);setNotice("");setError("");
  try{
   if(kind==="policy"){await rpc("v4_ops_growth_capture_policy",{p_revision:s.policy.revision,p_enabled:!s.policy.capture_enabled,p_reason:reason});setNotice("归因开关已更新；奖励发放仍关闭。")}
   else {
    if(!canEdit)return;
    const a=nano(amount),b=nano(budget);
    if(BigInt(a)>BigInt(b)||!start||!end||Date.parse(end)<=Date.parse(start))throw Error("请检查金额、预算及活动时间");
    await rpc("v4_ops_growth_create_campaign",{p_title:title,p_event:event,p_reward:reward,p_beneficiary:beneficiary,p_reward_nano:a,p_budget_nano:b,p_limit:Number(limit),p_start:new Date(start).toISOString(),p_end:new Date(end).toISOString(),p_review_days:Number(review),p_attribution_days:Number(windowDays),p_reason:reason});
    setTitle("");setNotice("活动草稿已创建，不会自动发布或产生奖励。");
   }
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:"操作失败")}finally{locked.current=false;setBusy(false)}
 }
 async function reviewAction(name:string,args:Record<string,unknown>){if(!root||locked.current||reason.trim().length<5)return;if(!window.confirm("确认本次资格审核或预算预留操作？不会实际发放奖励。"))return;locked.current=true;setBusy(true);setError("");setNotice("");try{await rpc(name,{...args,p_reason:reason});await refresh();setNotice("记录已更新，资金执行仍关闭。")}catch(e){setError(e instanceof Error?e.message:"操作失败")}finally{locked.current=false;setBusy(false)}}
 return <section className="space-y-4 rounded-xl border border-white/10 p-4">
  <div><h2 className="text-lg font-semibold">Growth Center · 邀请与裂变奖励</h2><p className="text-sm text-zinc-400">活动草稿与首次归因。仅支持受控活动资格审核；TON 发放、Ads 入账及提现尚未启用。</p></div>
  {error&&<p role="alert" className="text-amber-200 break-all">{error}</p>}{notice&&<p role="status">{notice}</p>}
  <button className={btn} disabled={busy} onClick={()=>void refresh()}>刷新数据</button>
  {!s?<p>推广接口尚未就绪或无权限。</p>:<>
   <div className="grid gap-2 sm:grid-cols-3">{[["推广码",s.referral_codes],["已捕获归因",s.attributions],["奖励执行","关闭"]].map(([label,value])=><div key={label} className="rounded-lg bg-white/5 p-3">{label}<p className="text-xl">{value}</p></div>)}</div>
   <p>身份归因：{s.policy.capture_enabled?"启用":"关闭"} · 归因不代表新客资格或奖励资格</p>
   {(root||canEdit)&&<label className="block">操作原因<input className={inp} value={reason} onChange={e=>setReason(e.target.value)} maxLength={500}/></label>}
   {root&&<button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void action("policy")}>{s.policy.capture_enabled?"暂停归因":"启用归因（不发奖励）"}</button>}
   {canEdit&&<form className="space-y-3 border-t border-white/10 pt-4" onSubmit={e=>{e.preventDefault();void action("create")}}>
    <h3 className="font-semibold">创建活动草稿</h3>
    <label className="block">活动名称<input required maxLength={100} className={inp} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <div className="grid gap-3 sm:grid-cols-3">
     <label>有效事件<select className={inp} value={event} onChange={e=>setEvent(e.target.value)}>{Object.entries(events).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>奖励类型<select className={inp} value={reward} onChange={e=>setReward(e.target.value)}>{Object.entries(rewards).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>奖励对象<select className={inp} value={beneficiary} onChange={e=>setBeneficiary(e.target.value)}>{Object.entries(beneficiaries).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
     <label>单次金额（TON）<input className={inp} inputMode="decimal" required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
     <label>总预算（TON）<input className={inp} inputMode="decimal" required value={budget} onChange={e=>setBudget(e.target.value)}/></label>
     <label>每人次数上限<input className={inp} required type="number" min="1" max="10000" value={limit} onChange={e=>setLimit(e.target.value)}/></label>
     <label>开始时间（本地）<input className={inp} required type="datetime-local" value={start} onChange={e=>setStart(e.target.value)}/></label>
     <label>结束时间（本地）<input className={inp} required type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)}/></label>
     <label>归因窗口（天）<input className={inp} required type="number" min="1" max="365" value={windowDays} onChange={e=>setWindowDays(e.target.value)}/></label>
     <label>审核期（天）<input className={inp} required type="number" min="0" max="365" value={review} onChange={e=>setReview(e.target.value)}/></label>
    </div><button className={btn} disabled={busy||reason.trim().length<5}>保存草稿</button>
   </form>}
   <h3 className="font-semibold">活动列表（最近 200 条）</h3>
   {!s.campaigns.length&&<p>暂无活动。</p>}
   {s.campaigns.map(c=><article key={c.id} className="rounded-lg border border-white/10 p-3 text-sm space-y-1"><strong>{c.title}</strong><p>{events[c.event_kind]} · {rewards[c.reward_kind]} · {beneficiaries[c.beneficiary]}</p><p>单次 {display(c.reward_nano)} TON / 预算 {display(c.budget_nano)} TON · 每人 {c.per_customer_limit} 次</p><p>{new Date(c.starts_at).toLocaleString()} — {new Date(c.ends_at).toLocaleString()}</p><p>审核 {c.review_days} 天 · 归因 {c.attribution_days} 天 · {c.state}</p>{root&&claims&&c.state!=="ended"&&<div className="flex flex-wrap gap-2">{(c.state==="draft"||c.state==="paused")&&["premium_paid","ads_first_deposit"].includes(c.event_kind)&&c.beneficiary!=="promoter"&&<button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void reviewAction("v4_ops_growth_campaign_state",{p_id:c.id,p_revision:c.revision,p_state:"active"})}>启用资格审核</button>}{c.state==="active"&&<button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void reviewAction("v4_ops_growth_campaign_state",{p_id:c.id,p_revision:c.revision,p_state:"paused"})}>暂停</button>}<button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void reviewAction("v4_ops_growth_campaign_state",{p_id:c.id,p_revision:c.revision,p_state:"ended"})}>结束活动</button></div>}{claims?.budgets.filter(b=>b.id===c.id).map(b=><p key={b.id}>已预留 {display(b.reserved_nano)} / {display(b.budget_nano)} TON（非实际发放）</p>)}</article>)}
   {root&&<section className="space-y-3 border-t border-white/10 pt-4"><h3 className="font-semibold">奖励资格审核与预算预留</h3>{!claims?<p>奖励审核接口未就绪。</p>:<><label className="block">活动<select className={inp} value={campaign} onChange={e=>setCampaign(e.target.value)}><option value="">请选择</option>{s.campaigns.filter(c=>c.state==="active").map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label><label className="block">真实 Premium 订单 / Ads 首充记录 UUID<input className={inp} value={source} onChange={e=>setSource(e.target.value)}/></label><button className={btn} disabled={busy||!campaign||!(/^[a-f0-9-]{36}$/i.test(source))||reason.trim().length<5} onClick={()=>void reviewAction("v4_ops_growth_reserve",{p_campaign:campaign,p_source:source})}>核验来源并预留预算</button><p className="text-sm text-zinc-400">审核通过仅保留奖励资格记录，不产生可用或可提现余额。</p>{claims.claims.map(c=><article key={c.id} className="border border-white/10 rounded-lg p-3 text-sm space-y-1"><p>{c.source_kind} · {display(c.amount_nano)} TON · {c.state}</p><p className="break-all">{c.source_id}</p><p>最早审核时间：{new Date(c.review_after).toLocaleString()}</p>{c.state==="pending"&&<div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||reason.trim().length<5||Date.parse(c.review_after)>Date.now()} onClick={()=>void reviewAction("v4_ops_growth_review",{p_id:c.id,p_revision:c.revision,p_accept:true})}>审核资格通过</button><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void reviewAction("v4_ops_growth_review",{p_id:c.id,p_revision:c.revision,p_accept:false})}>拒绝并释放预算</button></div>}</article>)}</>}</section>}
   {root&&<section className="space-y-3 border-t border-white/10 pt-4"><h3 className="font-semibold">奖励入账与 TON 提现审核</h3>{!credit?<p>奖励入账接口尚未就绪。</p>:<><p>Ads 入账：{credit.policy.ads_enabled?"启用":"关闭"} · TON 入账：{credit.policy.ton_enabled?"启用":"关闭"} · 提现申请：{credit.policy.withdrawal_enabled?"启用":"关闭"}</p><p>单笔 {display(credit.policy.min_nano)} – {display(credit.policy.max_nano)} TON · UTC 每日 {credit.policy.daily_limit} 次</p><p className="text-sm text-zinc-400">资格审核不等于实际付款。已通过提现保持锁定；拒绝才释放。资金执行未开放。</p>{credit.withdrawals.map(w=><article key={w.id} className="rounded-lg border border-white/10 p-3 text-sm space-y-1"><p>{display(w.amount_nano)} TON · {w.state==="approved"?"已审核，未支付":w.state==="requested"?"待审核":"已拒绝"}</p><p className="break-all">{w.wallet}</p><p>{new Date(w.created_at).toLocaleString()}</p>{w.state==="requested"&&<div className="flex flex-wrap gap-2"><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void reviewAction("v4_ops_growth_withdrawal_review",{p_id:w.id,p_revision:w.revision,p_accept:true})}>通过审核（保持锁定）</button><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void reviewAction("v4_ops_growth_withdrawal_review",{p_id:w.id,p_revision:w.revision,p_accept:false})}>拒绝并解锁</button></div>}</article>)}</>}</section>}
  </>}
 </section>
}
