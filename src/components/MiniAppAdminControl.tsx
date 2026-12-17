import {useEffect,useRef,useState} from "react";
import {canPause,featureEffective,features,pages,parseMiniAppAdminState,validReason,metricEvents,parseMiniAppMetrics,type MiniMetric,type MiniAppMetrics,type MiniAppAdminState,type MiniFeature,type MiniPage,type MiniTarget} from "../lib/mini-app-admin-policy.mjs";

const featureNames:Record<MiniFeature,string>={wallet:"钱包身份与广告授权",assets:"关联资产管理",subscriptions:"订阅与提醒",support:"客服工单",language:"语言设置",publicShare:"公开挂牌分享",invite:"邀请推广"};
const pageNames:Record<MiniPage,string>={marketplace:"商城",assets:"我的资产",orders:"我的订单",auctions:"热门拍卖",store:"我的店铺"};
const modeNames={disabled:"已关闭",root:"根管理员试点",verified:"已核验客户（只读配置展示）",public:"公开（只读配置展示）"};
const textFor=(target:MiniTarget)=>target==="all"?"整个 Mini App":target.startsWith("page:")?pageNames[target.slice(5) as MiniPage]:featureNames[target.slice(8) as MiniFeature];
const btn="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40";
const danger=btn+" border-amber-500/40 text-amber-200";
const issues:Record<string,string>={MINI_APP_POLICY_CHANGED:"配置已被其他操作更新，请重新读取后确认。",MINI_APP_STATE_INVALID:"返回的配置不完整，操作已禁止。",MINI_APP_PAUSE_INVALID:"目标或暂停原因不符合要求。",MINI_APP_ROOT_PILOT_REQUIRED:"只有根试点模式允许在本面板紧急暂停。",MINI_APP_ALREADY_PAUSED:"该功能或页面已暂停。",MINI_APP_LAST_PAGE:"不能移除最后一个页面；如需停止整个小程序，请使用整体暂停。",ROOT_REQUIRED:"仅根管理员可执行此操作。"};
type Props={rpc:(name:string,args?:Record<string,unknown>)=>Promise<unknown>;message:(e:unknown)=>string};
export function MiniAppAdminControl({rpc,message}:Props){
 const [state,setState]=useState<MiniAppAdminState|null>(null),[busy,setBusy]=useState(false),[reason,setReason]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const lock=useRef(false),active=useRef(false);
 const explain=(e:unknown)=>e instanceof Error&&issues[e.message]?issues[e.message]:message(e);
 async function refresh(){
  if(lock.current)return;lock.current=true;setBusy(true);setError("");setNotice("");setState(null);
  try{const s=parseMiniAppAdminState(await rpc("v4_ops_customer_mini_app_admin_state"));if(active.current)setState(s)}
  catch(e){if(active.current)setError("配置不可用："+explain(e))}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 useEffect(()=>{active.current=true;void refresh();return()=>{active.current=false}},[]);
 async function pause(target:MiniTarget){
  if(lock.current||!state||!canPause(state,target)||!validReason(reason))return;
  if(!window.confirm("确认暂停："+textFor(target)+"？此操作仅收紧 Mini App 当前根试点访问，恢复需受控复核。"))return;
  lock.current=true;setBusy(true);setError("");setNotice("");
  try{
   const next=parseMiniAppAdminState(await rpc("v4_ops_customer_mini_app_admin_pause",{p_version:state.version,p_target:target,p_reason:reason.trim()}));
   if(active.current){setState(next);setReason("");setNotice("已保存暂停并取得服务端最新配置。")}
  }catch(e){if(active.current){setState(null);setError(explain(e)+" 请重新读取实际状态后再操作。")}}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 const blocked=busy||!validReason(reason);
 return <section className="rounded-xl border border-white/10 p-4 space-y-3" translate="no">
  <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Mini App 试点控制</h2><button type="button" className={btn} disabled={busy} onClick={()=>void refresh()}>{busy?"正在处理…":"读取最新配置"}</button></div>
  <p className="text-sm text-zinc-400">显示数据库发布策略，不代表 Telegram 客户端在线或消息已发送。仅允许紧急收紧当前根试点；恢复须按既有受控部署流程核验。不会改变官网、Bot、已成立订单或资金门禁。</p>
  {error&&<p role="alert" className="text-amber-200 text-sm">{error}</p>}{notice&&<p role="status" className="text-green-300 text-sm">{notice}</p>}
  {state&&<>
   <div className="flex flex-wrap items-center gap-2 text-sm"><span className="rounded border border-white/15 px-2 py-1">{modeNames[state.mode]}</span><span className="text-zinc-400">更新于 {new Date(state.updatedAt).toLocaleString()}</span></div>
   <label className="block text-sm">暂停原因<input className="mt-1 w-full rounded-lg border border-white/15 bg-[#11151e] p-2" value={reason} maxLength={300} disabled={busy||state.mode!=="root"} onChange={e=>setReason(e.target.value)} placeholder="5–300 字符，不填写身份或安全凭证"/></label>
   <h3 className="font-medium text-sm">独立功能</h3>
   <div className="grid gap-2 sm:grid-cols-2">{features.map(k=><div key={k} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 p-2 text-sm"><div><p>{featureNames[k]}</p><p className="text-xs text-zinc-400">{state.features[k]?(featureEffective(state,k)?"根试点允许（仍需实际授权）":"已配置；当前门禁阻止"):"已关闭"}</p></div><button type="button" className={danger} disabled={blocked||!canPause(state,`feature:${k}`)} onClick={()=>void pause(`feature:${k}`)}>暂停</button></div>)}</div>
   <p className="text-xs text-zinc-400">暂停钱包身份会同时阻止依赖该身份的关联资产及广告读取；不撤回已经复制或发出的链接。</p>
   <h3 className="font-medium text-sm">入口页面</h3>
   <div className="grid gap-2 sm:grid-cols-2">{pages.map(k=><div key={k} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 p-2 text-sm"><div><p>{pageNames[k]}</p><p className="text-xs text-zinc-400">{state.pages.includes(k)?(state.mode==="root"?"已列入根试点":"已配置；非根试点模式"):"未放行"}</p></div><button type="button" className={danger} disabled={blocked||!canPause(state,`page:${k}`)} onClick={()=>void pause(`page:${k}`)}>暂停</button></div>)}</div>
   <button type="button" className={danger+" w-full"} disabled={blocked||!canPause(state,"all")} onClick={()=>void pause("all")}>紧急暂停整个 Mini App</button>
   <p className="text-xs text-zinc-400">暂停后服务端拒绝后续对应请求；旧客户端按钮、已加载快照和已分享链接可能仍存在，不能宣称已远程清除。</p>
   <h3 className="font-medium text-sm">最近暂停审计</h3>
   {!state.recent.length?<p className="text-xs text-zinc-400">暂无本面板暂停记录。</p>:<ul className="space-y-2">{state.recent.map(a=><li key={a.id} className="border-t border-white/10 pt-2 text-sm break-words">{textFor(a.target)} · {new Date(a.created_at).toLocaleString()}<p className="text-zinc-400">{a.reason}</p></li>)}</ul>}
  </>}
  <MiniAppMetricPanel rpc={rpc} message={message}/>
 </section>
}

const metricNames:Record<MiniMetric,string>={page_read:"列表读取",browse:"分类浏览",search:"关键词查询",detail:"详情读取",listing_check:"挂牌复核",account:"账户读取",wallet:"钱包相关响应",linked_assets:"关联资产读取",subscriptions:"订阅相关响应",support:"客服相关响应",language:"语言相关响应",share_eligible:"公开分享资格通过",share_unavailable:"公开分享资格未通过",invite_eligible:"邀请资格通过",invite_unavailable:"邀请资格不可用"};
function MiniAppMetricPanel({rpc,message}:Props){
 const [data,setData]=useState<MiniAppMetrics|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const active=useRef(false),lock=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 async function read(){
  if(lock.current)return;lock.current=true;setBusy(true);setData(null);setError("");
  try{const next=parseMiniAppMetrics(await rpc("v4_ops_customer_mini_app_metric_summary"));if(active.current)setData(next)}
  catch(e){if(active.current)setError("统计不可用："+message(e))}
  finally{lock.current=false;if(active.current)setBusy(false)}
 }
 return <div className="border-t border-white/10 pt-3 space-y-3">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium text-sm">Mini App 运行请求统计</h3><button type="button" className={btn} disabled={busy} onClick={()=>void read()}>{busy?"读取中…":"读取近七日"}</button></div>
  <p className="text-xs text-zinc-400">仅记录已验签且服务端成功响应的请求次数（含自动刷新及重复请求）。后台异步采集可能漏计；不代表独立访客、实际发送、成交或奖励。未观测的点击、分享、导入、上架及成交不计入。</p>
  {error&&<p role="alert" className="text-amber-200 text-sm">{error}</p>}
  {data&&<><p className="text-xs text-zinc-400">{data.from} 至 {data.through}（UTC） · {data.enabled?"根试点采集策略开启":"采集暂停或未启用"}。0 表示无已记录响应，不证明没有访问。</p>
   <div className="grid gap-2 sm:grid-cols-2">{metricEvents.map(k=><div className="flex justify-between gap-2 rounded-lg border border-white/10 p-2 text-sm" key={k}><span>{metricNames[k]}</span><span className="font-semibold tabular-nums">{Number(data.counts[k]).toLocaleString("zh-CN")}</span></div>)}</div></>}
 </div>
}
