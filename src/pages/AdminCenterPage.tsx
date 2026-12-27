import {CustomerBotMenuEditor} from "../components/CustomerBotMenuEditor"
import {MiniAppAdminControl} from "../components/MiniAppAdminControl";
import bundledPublicCopy from "../lib/public-ui-copy.json";
import bundledPublicPack from "../lib/public-language-pack.json";
import {useState,useEffect,useRef} from "react";
import {Link,useLocation,useSearchParams} from "react-router-dom";
import {AdminWorkspaceAuthority} from "../components/AdminWorkspaceAuthority";
import {useWorkspaceAuthority} from "../hooks/useWorkspaceAuthority";
import {type AdminWalletAdmission} from "../lib/admin-wallet-admission";
import {useAdminSession} from "../components/AdminSessionProvider";
import {Address} from "@ton/core";
import {supabase} from "../lib/supabase";
import {startOpsTelegram} from "../lib/ops-telegram-login";
import {useAdminVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
import {AdsAdminMfa} from "../components/AdsAdminMfa";
import {GrowthCenter} from "../components/GrowthCenter";
import {AdminShell,adminNavigation} from "../components/AdminShell";
import {AdminWalletToolbar} from "../components/AdminWalletToolbar";
import {AdminWalletStep} from "../components/AdminWalletStep";
import {withAdminReadDeadline,adminSessionRejected,retryAdminRead,adminWorkspaceReadMode} from "../lib/admin-session-recovery";
import {uniqueAdminTasks,ownedSupportTasks,isBotSupportTask} from "../lib/admin-support-tasks";
type Task={id:string;module:string;source_ref:string;title:string;priority:number;state:string;assignee:string|null;revision:number;due_at:string|null;source_active:boolean|null;source_state:string|null;archived_at?:string|null;archive_reason?:string|null};
type Member={wallet:string;name:string;active:boolean;revision:number;scopes:string[];expires_at:string};
type Snapshot={wallet:string;root:boolean;scopes:string[];tasks:Task[];members:Member[];source_synced_at:string|null;source_degraded:boolean;session_expires_at:string;archived_tests:Task[];counts:{open:number;claimed:number;reviewed:number;urgent:number;total:number}};
const modules=["products","trades","channels","auctions","premium","ads","finance","support","bots","language","system"];
const moduleLabels:Record<string,string>={products:"商品管理",trades:"交易管理",channels:"频道与群组",auctions:"拍卖管理",premium:"Premium 会员",ads:"广告管理",finance:"财务管理",support:"客户服务",bots:"机器人运营",language:"语言与翻译",system:"系统管理"};
const permissionLabels:Record<string,string>={read:"查看",claim:"领取待办",review:"审核",audit:"查看审计"};
const priorityLabels:Record<number,string>={0:"P0 · 紧急",1:"P1 · 高",2:"P2 · 普通",3:"P3 · 低"};
const taskLabels:Record<string,string>={open:"未领取",claimed:"处理中",reviewed:"已审核"};
function scopeLabel(s:string){const [m,a]=s.split(":");return (moduleLabels[m]??m)+" · "+(permissionLabels[a]??a)}
const templates:Record<string,string[]>={
 "运营经理":["products","trades","channels","auctions","premium","ads","support"].flatMap(m=>["read","claim","review","audit"].map(a=>m+":"+a)),
 "商品管理员":["products:read","products:claim","products:review"],
 "交易管理员":["trades","channels","auctions"].flatMap(m=>["read","claim","review"].map(a=>m+":"+a)),
 "Premium 员工":["premium:read","premium:claim","premium:review"],
 "广告管理员":["ads:read","ads:claim","ads:review"],
 "财务审核":["finance","trades"].flatMap(m=>["read","claim","review"].map(a=>m+":"+a)),
 "客服":["support:read","support:claim","support:review"],
 "Bot 运营":["bots:read","bots:claim","bots:review"],
 "翻译":["language:read","language:claim","language:review"],
 "只读审计员":modules.flatMap(m=>[m+":read",m+":audit"])
};
const btn="rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-40";
const inp="w-full rounded-lg border border-white/15 bg-[#11151e] p-2";
const adminErrors:Record<string,string>={
 ADMIN_FRESH_PROOF_REQUIRED:"钱包证明已过期，请重新验证管理员钱包。",
 ADMIN_FAST_SESSION_EXPIRED:"安全会话已过期，请重新登录。",
 ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED:"请展开敏感操作验证，完成钱包签名后重新提交。",
 SUPPORT_ACCESS_DENIED:"当前工单授权或处理人已变化，请刷新后台后重试。",
 SUPPORT_TICKET_CHANGED:"工单已处理或发生变化，请刷新后台。",
 INVALID_SUPPORT_RESPONSE:"回复需要 5–300 字符，不能包含链接、控制字符或尖括号。",
 ADMIN_RECENT_MFA_REQUIRED:"请先在本页完成敏感操作的六位验证码验证，然后重新提交。",
 ADMIN_ACCESS_DENIED:"管理会话未开启、已过期或授权已撤销；请确认钱包授权状态。",
 ADMIN_MFA_REQUIRED:"二次认证已失效，请重新完成 MFA。",
 ADMIN_SESSION_INVALID:"正式账户会话失效，请重新登录。",
 ADMIN_FORMAL_ACCOUNT_REQUIRED:"请使用正式管理员或员工账户登录。",
 ADMIN_INVITE_INVALID:"邀请无效、已过期或与当前钱包不匹配，请联系管理员重发。",
 MEMBER_REVISION_CONFLICT:"授权记录已变化，请刷新后重新编辑。",
 INVALID_MEMBER_GRANT:"员工授权参数无效，请检查钱包、权限和授权期限。",
 TASK_CONFLICT:"任务状态已变化，请刷新后重试。",
 TASK_NOTE_DENIED:"任务状态或核查权限已变化，请刷新后重试。",
 INVALID_NOTE:"核查记录需为 5–500 字符，不含控制字符或尖括号。",
 TASK_ACTION_DENIED:"当前任务状态或权限不允许此操作。",
 ROOT_ALREADY_ACTIVATED:"根钱包已激活，无需再次生成邀请。"
};
function adminMessage(e:unknown){const msg=e instanceof Error?e.message:"操作失败";return adminErrors[msg]??msg;}
function useClock(){const [now,setNow]=useState(()=>Date.now());useEffect(()=>{const id=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(id)},[]);return now;}
type Invite={code:string;expires:number};
function InviteDisplay({invite}:{invite:Invite}){
 const now=useClock(),seconds=Math.max(0,Math.floor((invite.expires-now)/1000));const [notice,setNotice]=useState("");
 if(seconds===0)return <p className="text-amber-200">邀请已过期，请重新生成。</p>;
 return <div className="space-y-2"><p className="text-amber-200">一次性邀请（仅私下发送） · 剩余 {Math.floor(seconds/60)} 分 {seconds%60} 秒</p><p className="break-all">{invite.code}</p><button className={btn} onClick={async()=>{try{await navigator.clipboard.writeText(invite.code);setNotice("已复制")}catch{setNotice("复制失败，请手动复制")}}}>复制邀请</button>{notice&&<span role="status">{notice}</span>}</div>;
}
type BotStatus={bound:boolean;can_bind?:boolean;policy:{revision:number;internal_enabled:boolean;staff_ads_reject:boolean};health:{kind:string;healthy:boolean;checked_at:string}[]};
function BotCenter({root}:{root:boolean}){
 const {rpc}=useWorkspaceAuthority();
 const [s,setS]=useState<BotStatus|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[reason,setReason]=useState("");
 async function refresh(){try{setS(await rpc("v4_ops_bot_status") as BotStatus);setError("")}catch{setS(null);setError("Bot 配置不可用")}}
 useEffect(()=>{void refresh();const id=window.setInterval(()=>void refresh(),15000);return()=>window.clearInterval(id)},[]);
 async function act(name:string,args:Record<string,unknown>={}){if(busy)return;setBusy(true);try{await rpc(name,args);await refresh()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-xl border border-white/10 p-4 space-y-3"><h2 className="font-semibold">双 Bot 控制中心</h2><p className="text-sm text-zinc-400">内部通知 @NFTtzbot · 客户服务 @FgmtBot。客户现有通知流程保持独立。</p>{error&&<p role="alert">{error}</p>}<p className="text-sm text-zinc-400">身份绑定在总待办顶部独立处理；启动 Bot 不等于消息已经送达。</p><a href="https://t.me/NFTtzbot" target="_blank" rel="noreferrer" className="block text-sky-300 text-sm">启动内部 Bot 后再绑定</a><button className={btn} disabled={busy||!s?.bound} onClick={()=>void act("v4_ops_bot_unbind")}>{s?.bound?"解除内部通知绑定":"绑定已验证 Telegram 身份"}</button>{s&&<><p className="text-sm">内部通知：{s.policy.internal_enabled?"已配置启用（仍需运行服务）":"关闭"}；身份绑定：{s.bound?"已绑定（发送需私聊可用）":"未绑定"}</p>{s.health.map(h=><p key={h.kind} className="text-sm">{h.kind==="internal"?"@NFTtzbot":"@FgmtBot"}：{h.healthy&&Date.now()-Date.parse(h.checked_at)<180000?"身份检查通过":"不可用或检查过期"} · {new Date(h.checked_at).toLocaleString()}</p>)}{!s.health.length&&<p className="text-xs text-zinc-400">暂无运行端身份检查记录。</p>}{root&&<><input className={inp} value={reason} onChange={e=>setReason(e.target.value)} placeholder="设置变更原因"/><button className={btn} disabled={busy||reason.trim().length<5||(!s.policy.internal_enabled&&(!s.bound||!s.health.some(h=>h.kind==="internal"&&h.healthy&&Date.now()-Date.parse(h.checked_at)<120000)))} onClick={()=>void act("v4_ops_bot_config",{p_revision:s.policy.revision,p_enabled:!s.policy.internal_enabled,p_staff_reject:s.policy.staff_ads_reject,p_reason:reason})}>{s.policy.internal_enabled?"暂停内部通知":"启用内部通知"}</button> <button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void act("v4_ops_bot_config",{p_revision:s.policy.revision,p_enabled:s.policy.internal_enabled,p_staff_reject:!s.policy.staff_ads_reject,p_reason:reason})}>{s.policy.staff_ads_reject?"关闭受限广告拒绝审核":"启用受限广告拒绝审核"}</button></>}</>}</section>
}
type CustomerDispatch={policy:{channel_id:string|null;official_enabled:boolean;revision:number};recent:{id:string;kind:string;state:string;created_at:string;finished_at:string|null;message_id:string|null}[]};
function CustomerLookupControl(){
 const {rpc}=useWorkspaceAuthority();
 const [p,setP]=useState<{enabled:boolean;revision:number}|null>(null),[reason,setReason]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function refresh(){try{setP(await rpc("v4_ops_customer_lookup_policy") as {enabled:boolean;revision:number});setError("")}catch(e){setP(null);setError("客户查询配置读取失败："+adminMessage(e))}}
 useEffect(()=>{void refresh()},[]);
 async function toggle(){if(!p||busy)return;setBusy(true);try{await rpc("v4_ops_customer_lookup_config",{p_revision:p.revision,p_enabled:!p.enabled,p_reason:reason});await refresh()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 return <div className="space-y-2 border-t border-white/10 pt-3"><h3 className="font-medium">普通客户 NFT 查询</h3><p className="text-xs text-zinc-400">仅有效 Telegram 官网登录身份；每人每小时 10 次、全局 30 次。还需 VPS 查询开关及实际服务验收，不授予后台权限。</p>{error&&<p role="alert">{error}</p>}{p&&<><p>数据库放行：{p.enabled?"已配置允许":"关闭"}</p><input className={inp} value={reason} onChange={e=>setReason(e.target.value)} placeholder="变更原因"/><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void toggle()}>{p.enabled?"暂停普通客户查询":"允许已验证客户查询"}</button></>}</div>;
}
function TradeBroadcastControl(){
 const {rpc}=useWorkspaceAuthority();
 const [p,setP]=useState<{enabled:boolean;revision:number}|null>(null),[reason,setReason]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function refresh(){try{setP(await rpc("v4_ops_trade_broadcast_policy") as {enabled:boolean;revision:number});setError("")}catch(e){setP(null);setError("自动播报配置读取失败："+adminMessage(e))}}
 useEffect(()=>{void refresh()},[]);
 async function toggle(){if(!p||busy)return;setBusy(true);try{await rpc("v4_ops_trade_broadcast_config",{p_revision:p.revision,p_enabled:!p.enabled,p_reason:reason});await refresh()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 return <div className="space-y-2 border-t border-white/10 pt-3"><h3 className="font-medium">自动上架与真实成交播报</h3><p className="text-xs text-zinc-400">使用已授权官方频道；播报开启后的首次手动挂牌、已核验 V3 主网 NFT 托管上架及固定价真实成交。另需 VPS 开关；拍卖沿用独立队列。</p>{error&&<p role="alert">{error}</p>}{p&&<><p>数据库配置：{p.enabled?"允许":"关闭"}</p><input className={inp} value={reason} onChange={e=>setReason(e.target.value)} placeholder="变更原因"/><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void toggle()}>{p.enabled?"暂停自动播报":"允许自动播报"}</button></>}</div>;
}
function CustomerBotDispatch(){
 const {rpc}=useWorkspaceAuthority();
 const [s,setS]=useState<CustomerDispatch|null>(null),[channel,setChannel]=useState(""),[enabled,setEnabled]=useState(false),[en,setEn]=useState(""),[zh,setZh]=useState(""),[reason,setReason]=useState(""),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const request=useRef<{key:string;id:string}|null>(null);
 async function refresh(initial=false){try{const next=await rpc("v4_ops_customer_bot_snapshot") as CustomerDispatch;setS(next);if(initial){setChannel(next.policy.channel_id??"");setEnabled(next.policy.official_enabled)}}catch{setS(null)}}
 useEffect(()=>{void refresh(true);const t=window.setInterval(()=>void refresh(),15000);return()=>window.clearInterval(t)},[]);
 async function act(kind:"config"|"menu_preview"|"official_announcement"){
  if(busy||!s)return;
  if(kind==="official_announcement"&&!window.confirm("确认向已授权官方频道发送以下双语公开公告？"))return;
  setBusy(true);setError("");setNotice("");
  try{
   if(kind==="config"){await rpc("v4_ops_customer_bot_config",{p_revision:s.policy.revision,p_channel:channel.trim()||null,p_enabled:enabled,p_reason:reason});setNotice("配置已保存；实际发布前还会核验 Bot 频道权限。");await refresh(true)}
   else{
    const key=JSON.stringify([kind,en,zh,reason,s.policy.revision]);if(!request.current||request.current.key!==key)request.current={key,id:crypto.randomUUID()};
    await rpc("v4_ops_customer_bot_enqueue",{p_request:request.current.id,p_kind:kind,p_en:kind==="official_announcement"?en:null,p_zh:kind==="official_announcement"?zh:null,p_reason:reason});
    request.current=null;setNotice("已登记发送任务，实际发送以回执为准。");await refresh();
   }
  }catch(e){setError(adminMessage(e))}finally{setBusy(false)}
 }
 return <section className="rounded-xl border border-white/10 p-4 space-y-3"><h2 className="font-semibold">@FgmtBot 客户菜单与官方公告</h2><p className="text-sm text-zinc-400">首轮仅向已绑定根管理员私聊发送真实链接菜单预览，及明确授权的官方频道公告。公开菜单与私聊查询需独立运行开关；群组查询、自动商品播报及客户私密订单尚未接入本面板。</p><a href="https://t.me/FgmtBot" className="text-sky-300" target="_blank" rel="noreferrer">先启动 @FgmtBot</a>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{!s?<p>发送配置尚未加载或数据库尚未升级。</p>:<><input className={inp} value={reason} onChange={e=>setReason(e.target.value)} placeholder="操作原因（至少5字符）" maxLength={500}/><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void act("menu_preview")}>发送客户菜单至本人（受控验收）</button><div className="space-y-2 border-t border-white/10 pt-3"><label>官方频道数字 ID<input className={inp} value={channel} onChange={e=>setChannel(e.target.value)} placeholder="-100..." inputMode="text"/></label><label className="block"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/> 启用官方公告</label><button className={btn} disabled={busy||reason.trim().length<5||(!!channel.trim()&&!/^-[1-9][0-9]{5,19}$/.test(channel.trim()))||(enabled&&!channel.trim())} onClick={()=>void act("config")}>保存频道配置</button><p className="text-sm">已保存：{s.policy.channel_id??"未配置"} · {s.policy.official_enabled?"启用":"关闭"}</p><textarea className={inp} value={en} onChange={e=>setEn(e.target.value)} maxLength={600} placeholder="英文公告（单段，公开内容）"/><textarea className={inp} value={zh} onChange={e=>setZh(e.target.value)} maxLength={600} placeholder="中文公告（单段，公开内容）"/><button className={btn} disabled={busy||!s.policy.official_enabled||reason.trim().length<5||en.trim().length<5||zh.trim().length<5} onClick={()=>void act("official_announcement")}>发布双语官方公告</button></div><button className={btn} disabled={busy} onClick={()=>void refresh()}>刷新发送回执</button><CustomerLookupControl/><TradeBroadcastControl/>{s.recent.map(q=><div key={q.id} className="border-t border-white/10 pt-2 text-sm">{q.kind==="menu_preview"?"菜单预览":"官方公告"} · {q.state} · {new Date(q.created_at).toLocaleString()}{q.message_id&&<span> · Telegram message ID 已保存</span>}</div>)}</>}</section>
}
const supportIssueNames:Record<string,string>={order:"订单进度",delivery:"交付",refund:"退款",payment:"付款问题",deposit:"充值",review:"审核状态",display:"广告展示",login:"登录",identity:"身份核验",assets:"我的资产",general:"一般问题",other:"其他"};
function SupportDetail({task,canReview,onChanged}:{task:Task;canReview:boolean;onChanged:()=>void}){
 const {rpc}=useWorkspaceAuthority();
 const [detail,setDetail]=useState<Record<string,unknown>|null>(null),[reply,setReply]=useState(""),[error,setError]=useState(""),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[reload,setReload]=useState(0);
 const submitting=useRef(false);
 useEffect(()=>{
  let active=true;setLoading(true);setDetail(null);setError("");
  void (async()=>{try{
   const result=await withAdminReadDeadline(()=>rpc("v4_ops_support_detail",{p_task:task.id,p_revision:task.revision}),10000);
   if(!result||typeof result.id!=="string")throw Error("工单详情暂不可用，请重新读取。");
   if(active)setDetail(result as Record<string,unknown>);
  }catch(e){if(active)setError(adminMessage(e))}finally{if(active)setLoading(false)}})();
  return()=>{active=false};
 },[task.id,task.revision,reload]);
 async function resolve(){
  if(submitting.current||!detail||!canReview||reply.trim().length<5)return;
  submitting.current=true;setSaving(true);setError("");
  try{await rpc("v4_ops_support_resolve",{p_task:task.id,p_revision:task.revision,p_response:reply.trim()});setReply("");onChanged()}catch(e){setError(adminMessage(e))}finally{submitting.current=false;setSaving(false)}
 }
 return <div className="space-y-3" data-support-detail={task.id}>
  {loading&&<p role="status">正在读取工单详情…</p>}
  {error&&<p role="alert" className="text-amber-200">{error}</p>}
  {!loading&&!detail&&<button type="button" className={btn} onClick={()=>setReload(v=>v+1)}>重新读取工单</button>}
  {detail&&<><p>类别：{String(detail.category)} · 工单 {String(detail.id)}</p>{typeof detail.issue==="string"&&<p>具体问题：{supportIssueNames[detail.issue]??"其他"}</p>}{canReview?<><label className="block">给客户的回复<textarea className={inp} maxLength={300} value={reply} onChange={e=>setReply(e.target.value)} disabled={saving} placeholder="填写回复（勿提供密钥、收款链接或敏感信息）"/></label><button type="button" className={btn} disabled={saving||reply.trim().length<5} onClick={()=>void resolve()}>{saving?"正在提交回复…":"回复并结案（客户 /ticket 查看）"}</button></>:<p>当前授权仅允许读取工单。</p>}</>}
 </div>;
}
function SupportWorkspace({tasks,wallet,canReview,onChanged}:{tasks:Task[];wallet:string;canReview:boolean;onChanged:()=>void}){
 const owned=ownedSupportTasks(tasks,wallet);
 const [selected,setSelected]=useState("");
 const task=owned.find(t=>t.id===selected)??owned[0];
 if(!task)return null;
 return <section className="rounded-xl border border-sky-500/30 p-4 space-y-3 notranslate" translate="no" data-support-workspace="true">
  <h2 className="font-semibold">我的客服工单 · 回复工作区</h2>
  <label className="block">当前工单<select className={inp} value={task.id} onChange={e=>setSelected(e.target.value)}>{owned.map(t=><option key={t.id} value={t.id}>{t.title} · {t.source_ref.slice(12)}</option>)}</select></label>
  <SupportDetail key={task.id+":"+task.revision} task={task} canReview={canReview} onChanged={onChanged}/>
 </section>;
}
function BusinessDetail({task,reason,canReview,onChanged}:{task:Task;reason:string;canReview:boolean;onChanged:()=>void}){
 const {rpc}=useWorkspaceAuthority();
 const [d,setD]=useState<Record<string,unknown>|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function run(reject=false){if(busy)return;setBusy(true);setError("");try{if(reject){await rpc("v4_ops_reject_campaign",{p_id:task.id,p_revision:task.revision,p_reason:reason});setD(null);onChanged()}else setD(await rpc("v4_ops_business_detail",{p_id:task.id,p_revision:task.revision}) as Record<string,unknown>)}catch(e){setD(null);setError(e instanceof Error?e.message:"读取失败")}finally{setBusy(false)}}
 return <div className="mt-2 space-y-2"><button className={btn} disabled={busy} onClick={()=>void run()}>读取已领取业务资料</button>{error&&<p role="alert" className="text-amber-200">{error}</p>}{d&&<div className="rounded-lg bg-white/5 p-3 text-sm break-all">{Object.entries(d).map(([k,v])=><p key={k}>{k}：{String(v??"")}</p>)}{d.kind==="premium"&&<p className="text-amber-200">仅核查资料；请勿依据本页面重复赠送。实际交付仍由原授权流程完成。</p>}{d.kind==="ads"&&canReview&&<button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void run(true)}>拒绝待审核广告（需要根管理员启用）</button>}</div>}</div>
}

type LanguageSnapshot={revision:number;version:number;draft:Record<string,Record<string,string>>;published:Record<string,Record<string,string>>;versions:{version:number;reason:string;created_at:string}[]};
function LanguageCenter({root,canEdit}:{root:boolean;canEdit:boolean}){
 const {rpc}=useWorkspaceAuthority();
 const [s,setS]=useState<LanguageSnapshot|null>(null),[key,setKey]=useState("nav.home"),[lang,setLang]=useState("zh"),[value,setValue]=useState(""),[reason,setReason]=useState(""),[query,setQuery]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[restore,setRestore]=useState("");
 async function refresh(){try{setS(await rpc("v4_ops_language_snapshot") as LanguageSnapshot);setError("")}catch{setS(null);setError("语言词库暂不可用")}}
 useEffect(()=>{void refresh()},[]);
 useEffect(()=>{setValue(s?.draft[key]?.[lang]??"")},[s,key,lang]);
 async function act(name:string,args:Record<string,unknown>){if(busy)return;setBusy(true);try{await rpc(name,args);await refresh()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-xl border border-white/10 p-4 space-y-3"><h2 className="font-semibold">语言与翻译</h2><p className="text-sm text-zinc-400">仅公共非交易词条可在线编辑；英文标准文案固定，草稿需根管理员发布。交易及安全提示随前端版本发布，避免未经核验的改写。品牌名保持原样。</p>{error&&<p role="alert">{error}</p>}<div className="grid gap-2 sm:grid-cols-3"><div className="rounded-lg bg-white/5 p-3">随版本发布的公共词条 <strong>{Object.keys(bundledPublicPack).length}</strong></div><div className="rounded-lg bg-white/5 p-3">随版本发布的补充词条 <strong>{Object.keys(bundledPublicCopy).length}</strong></div><div className="rounded-lg bg-white/5 p-3">本地语言 <strong>8</strong> 种</div></div><p className="text-xs text-zinc-400">词条数量不等于全站覆盖率。历史业务遗漏及第三方界面单独核验；数据库不可用时前端仍使用本地词库。</p><button className={btn} onClick={()=>void refresh()}>刷新词库</button>{s&&<><p>当前发布版本 {s.version} · {Object.keys(s.draft).length} 条公共词条 × 8 语言</p><input className={inp} value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索词条或英文"/><select className={inp} value={key} onChange={e=>setKey(e.target.value)}>{Object.entries(s.draft).filter(([k,v])=>k===key||(k+" "+v.en).toLowerCase().includes(query.toLowerCase())).map(([k,v])=><option key={k} value={k}>{k} — {v.en}</option>)}</select><select className={inp} value={lang} onChange={e=>setLang(e.target.value)}>{["zh","zh-TW","ru","ar","ja","fr","es"].map(l=><option key={l}>{l}</option>)}</select><p>英文：{s.draft[key]?.en}</p><p>当前发布：{s.published[key]?.[lang]}</p><textarea className={inp} dir={lang==="ar"?"rtl":"ltr"} maxLength={400} value={value} readOnly={!canEdit} onChange={e=>setValue(e.target.value)}/><p className="text-sm">草稿预览：<span dir={lang==="ar"?"rtl":"ltr"}>{value}</span></p><input className={inp} value={reason} onChange={e=>setReason(e.target.value)} placeholder="修改或发布原因（至少 5 字符）"/>{canEdit&&<button className={btn} disabled={busy||reason.trim().length<5||!value.trim()} onClick={()=>void act("v4_ops_language_edit",{p_revision:s.revision,p_key:key,p_lang:lang,p_value:value,p_reason:reason})}>保存草稿</button>}{root&&<><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void act("v4_ops_language_publish",{p_revision:s.revision,p_reason:reason})}>发布全部已保存草稿</button><select className={inp} value={restore} onChange={e=>setRestore(e.target.value)}><option value="">选择历史版本</option>{s.versions.map(v=><option key={v.version} value={v.version}>v{v.version} · {v.reason}</option>)}</select><button className={btn} disabled={busy||!restore||reason.trim().length<5} onClick={()=>void act("v4_ops_language_publish",{p_revision:s.revision,p_reason:reason,p_restore_version:Number(restore)})}>恢复为新版本（覆盖现有草稿）</button></>}</>}</section>
}

type TranslationJob={id:string;campaign_id:string;lang:string;state:string;revision:number;source_title:string;source_description:string;translated_title:string|null;translated_description:string|null;current:boolean;publication_mode?:"human"|"automatic"|"blocked"};
type TranslationSnapshot={policy:{enabled:boolean;revision:number;auto_publish?:boolean};reserved_32d:number;limit:number;jobs:TranslationJob[]};
function DynamicTranslations({root}:{root:boolean}){
 const {rpc}=useWorkspaceAuthority();
 const [s,setS]=useState<TranslationSnapshot|null>(null),[id,setId]=useState(""),[lang,setLang]=useState("zh"),[selected,setSelected]=useState(""),[title,setTitle]=useState(""),[desc,setDesc]=useState(""),[reason,setReason]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const job=s?.jobs.find(j=>j.id===selected);
 async function refresh(){try{setS(await rpc("v4_ops_translation_snapshot") as TranslationSnapshot);setError("")}catch{setS(null);setError("动态翻译暂不可用")}}
 useEffect(()=>{void refresh()},[]);
 useEffect(()=>{setTitle(job?.translated_title??"");setDesc(job?.translated_description??"")},[job]);
 async function act(name:string,args:Record<string,unknown>){if(busy)return;setBusy(true);try{await rpc(name,args);await refresh()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-xl border border-white/10 p-4 space-y-3"><h2 className="font-semibold">动态广告翻译缓存</h2><p className="text-xs text-zinc-400">仅已审核广告自动排队。已验证的低风险原文及译文组合可自动发布；未知译文、品牌、金额或敏感格式仍需人工审核。关闭自动发布即停止自动译文展示；不改变广告审核和预算。</p>{error&&<p role="alert">{error}</p>}<button className={btn} onClick={()=>void refresh()}>刷新</button>{s&&<><p>32 天保守 UTF-8 预留单位（另有每日任务上限）：{s.reserved_32d} / {s.limit} · {s.policy.enabled?"已配置允许":"关闭"}</p><input className={inp} value={reason} onChange={e=>setReason(e.target.value)} placeholder="审核或配置原因"/>{root&&<><button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void act("v4_ops_translation_policy",{p_revision:s.policy.revision,p_enabled:!s.policy.enabled,p_reason:reason})}>{s.policy.enabled?"关闭机器翻译":"允许免费受控翻译"}</button><button className={btn} disabled={busy||reason.trim().length<5||(!s.policy.enabled&&!s.policy.auto_publish)} onClick={()=>void act("v4_ops_translation_auto_policy",{p_revision:s.policy.revision,p_enabled:!s.policy.auto_publish,p_reason:reason})}>{s.policy.auto_publish?"关闭自动发布并停止自动译文展示":"开启低风险自动发布"}</button><input className={inp} value={id} onChange={e=>setId(e.target.value)} placeholder="广告编号 UUID"/><select className={inp} value={lang} onChange={e=>setLang(e.target.value)}>{["en","zh","zh-TW","ru","ar","ja","fr","es"].map(l=><option key={l}>{l}</option>)}</select><button className={btn} disabled={busy||reason.trim().length<5||!/^[0-9a-f-]{36}$/i.test(id)} onClick={()=>{if(window.confirm("确认该广告公开文案可供翻译服务处理？含保护词的文案将进入人工处理。"))void act("v4_ops_translation_enqueue",{p_campaign:id,p_lang:lang,p_reason:reason})}}>登记翻译任务</button></>}<select className={inp} value={selected} onChange={e=>setSelected(e.target.value)}><option value="">选择任务（最近 50 条）</option>{s.jobs.map(j=><option key={j.id} value={j.id}>{j.lang} · {j.state} · {j.publication_mode==="automatic"?"自动发布":j.publication_mode==="blocked"?"已暂停":"人工"} · {j.source_title}</option>)}</select>{job&&<><p className="break-all">原文：{job.source_title} — {job.source_description}</p><p>状态：{job.current?job.state:"原文已变化，旧译文不可用"}</p><input className={inp} value={title} readOnly={!root} maxLength={200} onChange={e=>setTitle(e.target.value)} placeholder="译文标题"/><textarea className={inp} value={desc} readOnly={!root} maxLength={500} onChange={e=>setDesc(e.target.value)} placeholder="译文描述"/>{root&&<button className={btn} disabled={busy||!job.current||!["review","manual","failed","approved"].includes(job.state)||reason.trim().length<5||!title.trim()} onClick={()=>void act("v4_ops_translation_review",{p_id:job.id,p_revision:job.revision,p_title:title,p_description:desc,p_reason:reason})}>审核并保存译文（非广告批准）</button>}{root&&<button className={btn} disabled={busy||!job.current||!["review","approved","manual","failed"].includes(job.state)||job.publication_mode==="blocked"||reason.trim().length<5} onClick={()=>void act("v4_ops_translation_hold",{p_id:job.id,p_revision:job.revision,p_reason:reason})}>紧急停止该语言广告展示</button>}</>}</>}</section>
}
type BotTemplate={kind:string;version:number;revision:number;draft:Record<string,string>;published:Record<string,string>;versions:{version:number;reason:string}[]};
const smartSloganDefaults:Record<string,string>={slogan_en:"Your Assets. Your Freedom.",slogan_zh:"您的资产，您的自由。","slogan_zh-TW":"您的資產，您的自由。",slogan_ru:"Ваши активы. Ваша свобода.",slogan_es:"Tus activos. Tu libertad.",slogan_ja:"あなたの資産。あなたの自由。",slogan_fr:"Vos actifs. Votre liberté.",slogan_ar:"أصولك. حريتك."};
function BotTemplateCenter({root,canEdit}:{root:boolean;canEdit:boolean}){
 const {rpc}=useWorkspaceAuthority();
 const [items,setItems]=useState<BotTemplate[]>([]),[kind,setKind]=useState("internal"),[draft,setDraft]=useState<Record<string,string>>({}),[reason,setReason]=useState(""),[restore,setRestore]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [previewLanguage,setPreviewLanguage]=useState("slogan_en");
 const item=items.find(i=>i.kind===kind);const dirty=JSON.stringify(draft)!==JSON.stringify(item?.draft);
 async function refresh(){try{setItems(await rpc("v4_ops_bot_template_snapshot") as BotTemplate[]);setError("")}catch{setItems([]);setError("Bot 模板暂不可用")}}
 useEffect(()=>{void refresh()},[]);useEffect(()=>{setDraft(item?.draft??{});setRestore("")},[item]);
 async function act(name:string,args:Record<string,unknown>){if(!item||busy)return;setBusy(true);try{await rpc(name,{p_kind:kind,p_revision:item.revision,p_reason:reason,...args});await refresh()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-xl border border-white/10 p-4 space-y-3"><h2 className="font-semibold">双 Bot 消息模板</h2><p className="text-xs text-zinc-400">内部待办保留英中双语。客户新版欢迎语首行固定英文品牌链接；slogan 字段为八语言第二行，使用已有草稿、发布及回滚权限，新版轮询独立启用。旧 welcome 字段保留兼容。不发送测试消息。</p>{error&&<p role="alert">{error}</p>}<select className={inp} value={kind} onChange={e=>setKind(e.target.value)}><option value="internal">@NFTtzbot</option><option value="customer">@FgmtBot</option></select>{item&&<><p>已发布 v{item.version}</p>{kind==="customer"&&canEdit&&Object.keys(smartSloganDefaults).some(k=>!Object.hasOwn(draft,k))&&<button className={btn} onClick={()=>setDraft(d=>({...smartSloganDefaults,...d}))}>补齐八语言欢迎语草稿</button>}{Object.entries(draft).filter(([k])=>!k.startsWith("menu_")).map(([k,v])=><label key={k} className="block">{k}<input className={inp} value={v} maxLength={160} readOnly={!canEdit} onChange={e=>setDraft(d=>({...d,[k]:e.target.value}))}/></label>)}<div className="rounded-xl bg-[#212930] p-3 text-sm whitespace-pre-wrap">{kind==="customer"?<><select className={inp} value={previewLanguage} onChange={e=>setPreviewLanguage(e.target.value)}>{Object.keys(smartSloganDefaults).map(k=><option key={k} value={k}>{k.slice(7)}</option>)}</select><p className="font-semibold underline">Welcome to Freegment!</p><p>{draft[previewLanguage]??draft.slogan_en??smartSloganDefaults[previewLanguage]}</p></>:Object.values(draft).join("\n")+"\nSign in to review / 登录后台核查\nhttps://freegment.com/admin/tasks"}</div>{kind==="customer"&&<CustomerBotMenuEditor draft={draft} onChange={setDraft} language={previewLanguage.slice(7)} editable={canEdit}/>}<input className={inp} value={reason} onChange={e=>setReason(e.target.value)} placeholder="变更原因"/>{canEdit&&<button className={btn} disabled={busy||!dirty||reason.trim().length<5} onClick={()=>void act("v4_ops_bot_template_save",{p_config:draft})}>保存草稿</button>}{root&&<><button className={btn} disabled={busy||dirty||reason.trim().length<5} onClick={()=>{if(window.confirm("发布已保存 Bot 模板？"))void act("v4_ops_bot_template_publish",{})}}>发布模板</button><select className={inp} value={restore} onChange={e=>setRestore(e.target.value)}><option value="">历史版本</option>{item.versions.map(v=><option key={v.version} value={v.version}>v{v.version} · {v.reason}</option>)}</select><button className={btn} disabled={busy||!restore||reason.trim().length<5} onClick={()=>void act("v4_ops_bot_template_publish",{p_restore:Number(restore)})}>恢复历史版本</button></>}</>}</section>
}

type TaskEvent={id:number;wallet:string|null;action:string;created_at:string;detail:Record<string,unknown>};
function TaskHistory({task,canNote,onChanged}:{task:Task;canNote:boolean;onChanged:()=>void}){
 const {rpc}=useWorkspaceAuthority();
 const [events,setEvents]=useState<TaskEvent[]|null>(null),[note,setNote]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 async function load(){if(busy)return;setBusy(true);try{setEvents(await rpc("v4_ops_task_history",{p_id:task.id}) as TaskEvent[]);setError("")}catch(e){setEvents(null);setError(e instanceof Error?e.message:"读取失败")}finally{setBusy(false)}}
 async function save(){if(busy)return;setBusy(true);try{await rpc("v4_ops_task_note",{p_id:task.id,p_revision:task.revision,p_note:note});setNote("");setEvents(null);setError("");onChanged()}catch(e){setError(e instanceof Error?e.message:"保存失败")}finally{setBusy(false)}}
 return <div className="mt-3 space-y-2 border-t border-white/10 pt-3"><button className={btn} disabled={busy} onClick={()=>void load()}>处理记录 / 最近 50 条</button>{error&&<p role="alert">{error}</p>}{events&&<div className="space-y-2">{events.length===0?<p className="text-xs">暂无处理记录</p>:events.map(e=><div key={e.id} className="text-xs break-all"><p>{new Date(e.created_at).toLocaleString()} · {e.action} · {e.wallet??"—"}</p>{typeof e.detail.reason==="string"&&<p className="text-zinc-400">{e.detail.reason}</p>}</div>)}</div>}{canNote&&<><textarea className={inp} value={note} maxLength={500} onChange={e=>setNote(e.target.value)} placeholder="内部核查记录（不要填写密钥或客户敏感信息）"/><button className={btn} disabled={busy||note.trim().length<5} onClick={()=>void save()}>保存核查记录</button></>}</div>
}

function OpsTelegramBinding(){
 const {rpc,capture}=useWorkspaceAuthority();
 const [status,setStatus]=useState<BotStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function load(){try{setStatus(await rpc("v4_ops_bot_status") as BotStatus)}catch{setStatus(null)}}
 useEffect(()=>{void load();const id=window.setInterval(()=>void load(),15000);return()=>window.clearInterval(id)},[]);
 async function connect(){if(busy)return;setBusy(true);setError("");try{await startOpsTelegram(capture())}catch(e){setError(adminMessage(e));setBusy(false)}}
 async function unbind(){if(busy)return;setBusy(true);setError("");try{await rpc("v4_ops_bot_unbind");await load()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 return <section className="rounded-lg border border-white/10 p-3 text-sm space-y-2"><strong>内部 Bot 通知身份</strong><p>{!status?"正在核验…":status.bound?"数字 Telegram ID 已绑定；实际私聊送达待验收":status.can_bind?"尚未绑定：请先启动内部 Bot，再完成官方授权":"请根管理员先指定本员工数字 Telegram ID"}</p><a className="text-sky-300" href="https://t.me/NFTtzbot" target="_blank" rel="noreferrer">启动 @NFTtzbot</a>{" "}{status?.bound?<button className={btn} disabled={busy} onClick={()=>void unbind()}>解除通知绑定</button>:<button className={btn} disabled={busy||!status?.can_bind} onClick={()=>void connect()}>绑定 Telegram</button>}{error&&<p role="alert">{error}</p>}</section>
}
function Workspace({onClose,fast=false,legacy=false}:{onClose:()=>Promise<void>;fast?:boolean;legacy?:boolean}){
 const {rpc}=useWorkspaceAuthority();
 const [data,setData]=useState<Snapshot|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[code,setCode]=useState(""),[invite,setInvite]=useState<Invite|null>(null),[wallet,setWallet]=useState(""),[name,setName]=useState(""),[module,setModule]=useState("premium"),[scopes,setScopes]=useState<string[]>(["premium:read"]),[source,setSource]=useState(""),[title,setTitle]=useState(""),[reason,setReason]=useState(""),[priority,setPriority]=useState(1),[target,setTarget]=useState("");
 const [params]=useSearchParams(),[filterPriority,setFilterPriority]=useState("all");
 const requestedTab=params.get("section")??"tasks";
 const [filterModule,setFilterModule]=useState("all"),[filterState,setFilterState]=useState("active"),[query,setQuery]=useState(""),[days,setDays]=useState(30);
 const now=useClock(),started=useRef(false);
 const [accessError,setAccessError]=useState(""),[opening,setOpening]=useState(true),[readUnavailable,setReadUnavailable]=useState(false);
 const snapshotVersion=useRef(0),refreshing=useRef(false),lastSuccessAt=useRef(0);
 const [showArchive,setShowArchive]=useState(false),[tgId,setTgId]=useState("");
 async function refresh(){const version=++snapshotVersion.current;refreshing.current=true;try{const next=await withAdminReadDeadline(()=>retryAdminRead(async()=>({data:await rpc("v4_ops_snapshot"),error:null})),10000).then(r=>r.data as Snapshot);if(version!==snapshotVersion.current)return;setData({...next,tasks:uniqueAdminTasks(next.tasks)});lastSuccessAt.current=Date.now();setReadUnavailable(false);setAccessError("")}catch(e){if(version!==snapshotVersion.current)return;if(adminSessionRejected(e)){lastSuccessAt.current=0;setData(null);setInvite(null);setReadUnavailable(false);setAccessError(adminMessage(e))}else{setReadUnavailable(true);setAccessError("后台正在重新同步，暂时暂停业务操作。")}}finally{if(version===snapshotVersion.current)refreshing.current=false}}
 useEffect(()=>{if(started.current)return;started.current=true;void (async()=>{try{if(!fast)await rpc("v4_ops_resume_session")}catch(e){setAccessError(adminMessage(e))}finally{await refresh();setOpening(false)}})()},[]);
 useEffect(()=>{const id=window.setInterval(()=>{if(!refreshing.current)void refresh()},readUnavailable?5000:15000);return()=>window.clearInterval(id)},[readUnavailable]);

 const remaining=data?Math.max(0,Math.floor((Date.parse(data.session_expires_at)-now)/1000)):0;
 const readMode=adminWorkspaceReadMode({hasSnapshot:!!data,remaining,unavailable:readUnavailable,lastSuccessAt:lastSuccessAt.current,now});
 const validData=readMode!=="hidden"?data:null;
 const allowedTabs=validData?["tasks","overview","account",...(validData.root?["staff","history"]:[]),...(validData.root||validData.scopes.includes("bots:read")?["bots","growth"]:[]),...(validData.root||validData.scopes.includes("language:read")?["language"]:[])]:["tasks"];
 const tab=allowedTabs.includes(requestedTab)?requestedTab:"tasks";
 const requestedBotView=params.get("view")??"internal";
 const botView=requestedBotView==="templates"||requestedBotView==="customer"&&validData?.root?"templates"===requestedBotView?"templates":"customer":"internal";
 const groups=validData?adminNavigation(validData.root,validData.scopes,legacy&&validData.root):[];
 const heading=groups.flatMap(g=>g.items).find(i=>i.to==="/admin/tasks"+(tab==="tasks"?"":"?section="+tab))?.label??(tab==="overview"?"运营总览":"总待办中心");
 async function act(fn:()=>Promise<unknown>){if(busy)return;setBusy(true);setError("");try{await fn();await refresh()}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}
 function canonical(v:string){return Address.parse(v.trim()).toRawString().toLowerCase()}
 return <AdminShell groups={groups} title={heading} pending={opening} actions={validData&&!readUnavailable?<AdminWalletToolbar address={validData.wallet} disabled={busy} onDisconnect={()=>void act(onClose)}/>:undefined} status={validData?<div className="flex flex-wrap items-center gap-3"><strong>{validData.root?"超级管理员":"员工工作台"}</strong><span>会话剩余 {Math.floor(remaining/60)} 分 {remaining%60} 秒</span><span className={validData.source_degraded?"text-[#D4AC62]":""}>{validData.source_degraded?"来源同步失败，显示上次结果":"业务来源同步"}：{validData.source_synced_at?new Date(validData.source_synced_at).toLocaleString():"未同步"}</span><button className="text-[#80C7F0]" disabled={busy} onClick={()=>void refresh()}>刷新</button></div>:undefined}><div className="space-y-5">
  {error&&<p role="alert" className="text-amber-200 break-all">{error}</p>}
  {accessError&&<div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/20 px-3 py-2 text-sm text-amber-200"><span>{accessError}{readMode==="paused"?" 当前页面保留，恢复连接后自动解除暂停。":""}</span>{readUnavailable&&<button type="button" className={btn} onClick={()=>{if(!refreshing.current)void refresh()}}>重新同步</button>}</div>}
  {opening?<div role="status" className="rounded-lg border border-[#29323D] bg-[#141A23] p-5 text-sm text-[#929EAD]">正在读取工作区数据…</div>:readUnavailable&&!validData?<section className="rounded-lg border border-[#29323D] bg-[#141A23] p-6 space-y-3"><p>暂未取得最新授权数据，正在自动重新同步。</p><button className={btn} onClick={()=>{if(!refreshing.current)void refresh()}}>重新读取</button></section>:!validData?<section className="space-y-3"><p>{fast?"安全会话已到期或失效，请结束会话并重新登录。":data?"管理会话已到期，请在上方重新验证管理员钱包。":"已授权账户将自动尝试恢复会话；首次激活需输入有效邀请。被撤权的员工不能自行恢复。"}</p>{fast?<button className={btn} onClick={()=>void act(onClose)}>重新登录</button>:<><button className={btn} disabled={busy} onClick={()=>void act(()=>rpc("v4_ops_open_session"))}>开启会话</button><input className={inp} value={code} onChange={e=>setCode(e.target.value)} placeholder="一次性邀请编号" autoComplete="off"/><button className={btn} disabled={busy||!code.trim()} onClick={()=>void act(async()=>{await rpc("v4_ops_redeem",{p_token:code.trim()});setCode("")})}>激活授权</button></>}</section>:<div className="space-y-5" inert={readMode==="paused"} aria-disabled={readMode==="paused"}>
   {fast&&<details className="rounded-lg border border-[#29323D] bg-[#141A23] p-3"><summary className="cursor-pointer text-sm">敏感操作验证（需要时展开）</summary><div className="mt-2"><AdminWalletStep onVerified={refresh} legacy={<FastSessionMfa onVerified={refresh}/>}/></div></details>}
   {tab==="account"&&<section className="space-y-4"><h2 className="text-xl font-semibold">账户与通知设置</h2><p className="break-all text-sm text-[#929EAD]">已验证管理钱包：{validData.wallet}</p><OpsTelegramBinding key={validData.wallet}/><Link className={btn} to="/admin/login">邮箱恢复登录</Link></section>}
   {(tab==="tasks"||tab==="overview")&&<><h1 className="text-2xl font-semibold">{tab==="tasks"?"总待办中心":"运营总览"}</h1><p className="text-sm text-[#929EAD]">授权任务统计 · 列表最多200条 · 已审核不代表交付或资金结算完成。</p><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["未领取",validData.counts.open],["紧急",validData.counts.urgent],["我的处理中",validData.counts.claimed],["已审核",validData.counts.reviewed]].map(([k,v])=><button type="button" key={k} className="rounded-lg bg-[#141A23] border border-[#29323D] p-4 text-left disabled:cursor-default" disabled={tab==="overview"} onClick={()=>{setFilterState(k==="未领取"?"open":k==="我的处理中"?"claimed":k==="已审核"?"reviewed":"active");setFilterPriority(k==="紧急"?"0":"all")}}><span className="text-sm text-[#929EAD]">{k}</span><p className="mt-2 text-3xl tabular-nums">{v}</p></button>)}</div></>}
   {tab==="overview"&&<section className="rounded-lg border border-[#29323D] bg-[#141A23] p-4 space-y-3"><h2 className="font-semibold">可核验运营数据</h2><p className="text-sm text-[#929EAD]">当前工作台已连接授权待办统计。真实成交金额、平台收入及业务趋势尚未接入统一授权总览，不显示推测数字。</p>{legacy&&validData.root&&<Link className={btn} to="/admin/dashboard">查看现有商品与订单统计</Link>}<Link className={btn} to="/admin/tasks">返回总待办</Link></section>}
   {tab==="bots"&&botView==="internal"&&(validData.root||validData.scopes.includes("bots:read"))&&<BotCenter root={validData.root}/>}{tab==="bots"&&botView==="customer"&&validData.root&&<><MiniAppAdminControl rpc={rpc} message={adminMessage}/><CustomerBotDispatch/></>}
   {tab==="bots"&&botView==="templates"&&(validData.root||validData.scopes.includes("bots:read"))&&<BotTemplateCenter root={validData.root} canEdit={validData.root||validData.scopes.includes("bots:review")}/>}
   {tab==="growth"&&(validData.root||validData.scopes.includes("bots:read"))&&<GrowthCenter root={validData.root} canEdit={validData.root||validData.scopes.includes("bots:review")}/>}
   {tab==="language"&&(validData.root||validData.scopes.includes("language:read"))&&<DynamicTranslations root={validData.root}/> }

   {tab==="language"&&(validData.root||validData.scopes.includes("language:read"))&&<LanguageCenter root={validData.root} canEdit={validData.root||validData.scopes.includes("language:review")}/>}
   {(tab==="tasks"&&validData.tasks.some(t=>t.state==="open"||t.state==="claimed")||tab==="staff")&&<label>操作原因（至少 5 个字符）<input className={inp} value={reason} onChange={e=>setReason(e.target.value)} maxLength={500}/></label>}
   {tab==="staff"&&validData.root&&<section className="space-y-3 rounded-xl border border-white/10 p-4"><h2 className="font-semibold">员工授权</h2><p className="text-sm text-zinc-400">授权仅适用于此任务中心，不赋予资金、旧后台或合约签名权限。新邀请 10 分钟有效；员工授权期限可选。</p><input className={inp} value={wallet} onChange={e=>setWallet(e.target.value)} placeholder="员工 TON 钱包地址"/><input className={inp} value={name} onChange={e=>setName(e.target.value)} placeholder="员工名称" maxLength={80}/><select className={inp} value="" onChange={e=>{if(templates[e.target.value])setScopes(templates[e.target.value])}}><option value="">选择角色模板 / 自定义</option>{Object.keys(templates).map(k=><option key={k}>{k}</option>)}</select><select className={inp} value={days} onChange={e=>setDays(Number(e.target.value))}>{[1,7,30,180].map(d=><option key={d} value={d}>{d} 天</option>)}</select><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{modules.map(m=><div key={m} className="rounded-lg border border-[#29323D] bg-[#141A23] p-3 text-sm"><strong className="mb-2 block">{moduleLabels[m]??m}</strong><div className="grid grid-cols-2 gap-2">{["read","claim","review","audit"].map(a=>{const s=m+":"+a;return <label key={s} className="ml-2"><input type="checkbox" checked={scopes.includes(s)} onChange={e=>setScopes(old=>e.target.checked?[...old,s]:old.filter(x=>x!==s))}/> {permissionLabels[a]??a}</label>})}</div></div>)}</div><button className={btn} disabled={busy||reason.trim().length<5||!name.trim()||!wallet.trim()||!scopes.length} onClick={()=>{setInvite(null);void act(async()=>{const issued=Date.now(),w=canonical(wallet),old=validData.members.find(x=>x.wallet===w);const token=await rpc("v4_ops_set_member",{p_wallet:w,p_name:name,p_scopes:scopes,p_expires:new Date(issued+days*86400000-1000).toISOString(),p_revision:old?.revision??0,p_reason:reason});setInvite({code:String(token),expires:issued+600000})})}}>生成 / 重发邀请</button>{invite&&<InviteDisplay key={invite.code} invite={invite}/>}<label>员工数字 Telegram ID（选中下方员工后填写）<input className={inp} value={tgId} onChange={e=>setTgId(e.target.value)} placeholder="数字 ID，不是 @用户名" inputMode="numeric"/></label><button className={btn} disabled={busy||reason.trim().length<5||!wallet.trim()||!/^([1-9][0-9]{0,19})$/.test(tgId)} onClick={()=>void act(async()=>{const w=canonical(wallet),m=validData.members.find(x=>x.wallet===w&&x.active);if(!m)throw Error("请先激活员工钱包授权");await rpc("v4_ops_bot_expect_id",{p_wallet:w,p_revision:m.revision,p_id:tgId,p_reason:reason});setTgId("")})}>指定员工 Telegram ID</button>{validData.members.map(m=><div key={m.wallet} className="border-t border-white/10 pt-2 text-sm"><strong>{m.name}</strong> · {m.active?"已激活":"未激活或已撤权"}<p className="break-all">{m.wallet}</p><p>{m.scopes.map(scopeLabel).join("、")}</p><button className={btn} onClick={()=>{setInvite(null);setTgId("");setWallet(m.wallet);setName(m.name);setScopes(m.scopes)}}>编辑</button> <button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>{setInvite(null);void act(()=>rpc("v4_ops_revoke_member",{p_wallet:m.wallet,p_revision:m.revision,p_reason:reason}))}}>撤权</button></div>)}</section>}
   {tab==="tasks"&&validData.root&&<details className="space-y-2 rounded-lg border border-[#29323D] p-4"><summary className="cursor-pointer font-medium">手动登记待核查任务</summary><select className={inp} value={module} onChange={e=>setModule(e.target.value)}>{modules.map(m=><option key={m} value={m}>{moduleLabels[m]??m}</option>)}</select><input className={inp} value={source} onChange={e=>setSource(e.target.value)} placeholder="真实业务对象编号" maxLength={200}/><input className={inp} value={title} onChange={e=>setTitle(e.target.value)} placeholder="任务标题（不要填密钥或个人敏感信息）" maxLength={160}/><select className={inp} value={priority} onChange={e=>setPriority(Number(e.target.value))}>{[0,1,2,3].map(p=><option key={p} value={p}>{priorityLabels[p]}</option>)}</select><button className={btn} disabled={busy||!source.trim()||!title.trim()} onClick={()=>void act(()=>rpc("v4_ops_create_task",{p_module:module,p_source_ref:source,p_title:title,p_priority:priority,p_due:null}))}>登记</button></details>}
   {tab==="tasks"&&validData.root&&validData.tasks.some(t=>t.state==="open"||t.state==="claimed")&&<label className="block max-w-2xl text-sm">分配 / 交接目标钱包<input className={inp} value={target} onChange={e=>setTarget(e.target.value)} placeholder="先核对外部业务结果，再选择员工"/></label>}
   {tab==="tasks"&&(validData.root||validData.scopes.includes("support:read"))&&<SupportWorkspace tasks={validData.tasks} wallet={validData.wallet} canReview={validData.root||validData.scopes.includes("support:review")} onChanged={()=>void refresh()}/>}
   {tab==="tasks"&&<section className="space-y-3"><h2 className="font-semibold">授权待办</h2><div hidden={!validData.tasks.length} className={validData.tasks.length?"grid gap-2 sm:grid-cols-3":"hidden"}><input className={inp} value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索任务编号或标题"/><select className={inp} value={filterModule} onChange={e=>setFilterModule(e.target.value)}><option value="all">全部模块</option>{modules.filter(m=>validData.root||validData.scopes.includes(m+":read")).map(m=><option key={m} value={m}>{moduleLabels[m]??m}</option>)}</select><select className={inp} value={filterState} onChange={e=>setFilterState(e.target.value)}><option value="active">活跃待办</option><option value="all">全部状态</option><option value="open">未领取</option><option value="claimed">处理中</option><option value="reviewed">已审核</option><option value="inactive">来源不再待处理</option></select><select className={inp} value={filterPriority} onChange={e=>setFilterPriority(e.target.value)}><option value="all">全部优先级</option>{[0,1,2,3].map(x=><option key={x} value={x}>{priorityLabels[x]}</option>)}</select></div>{!validData.tasks.length&&<div className="rounded-xl border border-[#29323D] bg-[#141A23] p-8 text-center space-y-2"><p className="font-semibold">暂无授权待办</p><p className="text-sm text-[#929EAD]">{validData.source_degraded?"业务同步异常，请刷新核验。":"新的待办将在业务同步后显示。"}</p></div>}{validData.tasks.filter(t=>(filterPriority==="all"||String(t.priority)===filterPriority)&&(filterModule==="all"||t.module===filterModule)&&(filterState==="all"||(filterState==="active"?t.state!=="reviewed"&&t.source_active!==false:filterState==="inactive"?t.source_active===false:t.state===filterState))&&(t.title+" "+t.source_ref+" "+t.id).toLowerCase().includes(query.toLowerCase())).map(t=><article key={t.id} className="rounded-xl border border-white/10 p-4"><p className="font-semibold">P{t.priority} · {t.title}</p><p className="text-sm text-zinc-400 break-all">{moduleLabels[t.module]??t.module} · {t.source_ref} · {taskLabels[t.state]??t.state} · {t.assignee??"未分配"}</p>{t.source_state&&<p className="text-xs text-zinc-400">业务来源：{t.source_state} · {t.source_active?"仍待核查":"来源不再待处理（非结案证明）"}</p>}{t.due_at&&<p>{new Date(t.due_at).toLocaleString()}</p>}{t.state==="claimed"&&t.assignee===validData.wallet&&t.source_active===true&&(t.source_ref.startsWith("auto:premium:")||t.source_ref.startsWith("auto:campaign:"))&&<BusinessDetail key={t.id+":"+t.revision} task={t} reason={reason} canReview={validData.root||validData.scopes.includes(t.module+":review")} onChanged={()=>void refresh()}/>}<div className="mt-2 flex flex-wrap gap-2">{t.state==="open"&&t.source_active!==false&&(validData.root||validData.scopes.includes(t.module+":claim"))&&<button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>void act(()=>rpc("v4_ops_task_action",{p_id:t.id,p_revision:t.revision,p_action:"claim",p_reason:reason}))}>领取</button>}{validData.root&&t.state==="claimed"&&t.assignee===validData.wallet&&t.source_active===true&&t.module==="ads"&&/^auto:campaign:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(t.source_ref)&&<Link className={btn} to={"/admin/ads?campaign="+t.source_ref.split(":")[2]}>打开实际广告审核</Link>}{t.state==="claimed"&&t.assignee===validData.wallet&&!isBotSupportTask(t)&&(validData.root||validData.scopes.includes(t.module+":review"))&&<><button className={btn} disabled={busy||reason.trim().length<5||t.source_ref.startsWith("auto:")&&(t.source_active!==false||validData.source_degraded)} onClick={()=>void act(()=>rpc("v4_ops_task_action",{p_id:t.id,p_revision:t.revision,p_action:"review",p_reason:reason}))}>记录核查完成</button>{t.source_ref.startsWith("auto:")&&(t.source_active!==false||validData.source_degraded)&&<span className="self-center text-xs text-zinc-400">先完成实际业务处理并等待来源核对；待办操作不会审批、交付或结算。</span>}</>}{validData.root&&((t.state==="open"&&t.source_active!==false)||t.state==="claimed")&&<button className={btn} disabled={busy||reason.trim().length<5||!target.trim()} onClick={()=>void act(()=>rpc("v4_ops_task_action",{p_id:t.id,p_revision:t.revision,p_action:t.state==="open"?"assign":"handoff",p_reason:reason,p_assignee:canonical(target)}))}>{t.state==="open"?"分配":"已核对，交接"}</button>}{validData.root&&t.state==="claimed"&&<button className={btn} disabled={busy||reason.trim().length<5} onClick={()=>{if(window.confirm("已核对外部业务结果？释放任务不会取消订单或退款。"))void act(()=>rpc("v4_ops_task_action",{p_id:t.id,p_revision:t.revision,p_action:"release",p_reason:reason}))}}>释放任务</button>}</div>{(validData.root||t.assignee===validData.wallet||validData.scopes.includes(t.module+":audit"))&&<TaskHistory key={t.id+":"+t.revision} task={t} canNote={t.state==="claimed"&&(validData.root||(t.assignee===validData.wallet&&validData.scopes.includes(t.module+":review")))} onChanged={()=>void refresh()}/>}</article>)}</section>}
   {tab==="history"&&validData.root&&!!validData.archived_tests?.length&&<section className="space-y-2 border-t border-white/10 pt-3"><button className={btn} onClick={()=>setShowArchive(v=>!v)}>{showArchive?"收起":"查看"}生产验收归档（{validData.archived_tests.length}）</button>{showArchive&&validData.archived_tests.map(t=><article key={t.id} className="rounded-xl border border-white/10 p-4"><p>{t.title} · {t.source_ref}</p><p className="text-xs text-zinc-400">归档前状态：{t.state} · {t.archived_at?new Date(t.archived_at).toLocaleString():""} · {t.archive_reason}</p><TaskHistory task={t} canNote={false} onChanged={()=>void refresh()}/></article>)}</section>}
   {tab==="history"&&validData.root&&!validData.archived_tests?.length&&<p>暂无生产验收归档。</p>}
   {tab==="history"&&validData.root&&<p className="text-sm text-[#929EAD]">此处展示现有验收归档；其他任务的处理日志可在对应任务详情查看。完整审计查询和导出尚待接入。</p>}
  </div>}
 </div></AdminShell>
}
function RootInvite(){
 const {rpc}=useWorkspaceAuthority();
 const [invite,setInvite]=useState<Invite|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 return <div className="space-y-2"><p>仅初次激活根钱包；需要既有邮箱管理员 MFA，邀请 10 分钟有效。</p><button className={btn} disabled={busy} onClick={async()=>{setBusy(true);setError("");setInvite(null);const issued=Date.now();try{const token=await rpc("v4_ops_root_invite");setInvite({code:String(token),expires:issued+600000})}catch(e){setError(adminMessage(e))}finally{setBusy(false)}}}>生成根钱包邀请</button>{invite&&<InviteDisplay key={invite.code} invite={invite}/>}{error&&<p role="alert">{error}</p>}</div>
}
function AdminWalletGate({legacy}:{legacy:boolean}){
 const {rpc}=useWorkspaceAuthority();
 const w=useAdminVerifiedTonWallet();const [recovery,setRecovery]=useState(false),[error,setError]=useState(""),[needsRoot,setNeedsRoot]=useState(false);
 useEffect(()=>{if(!legacy)return;let alive=true;async function check(){try{const status=await rpc("v4_ops_ui_status");if(alive)setNeedsRoot(status?.needs_root_invite===true)}catch{if(alive)setNeedsRoot(false)}}void check();const id=window.setInterval(()=>void check(),5000);return()=>{alive=false;window.clearInterval(id)}},[legacy]);
 async function disconnect(){setError("");try{await rpc("v4_ops_wallet_clear");await w.disconnectWallet()}catch{setError("无法确认服务器会话清除，请重试或退出正式账户。");throw Error("管理会话未能清除")}}
 return <>
 {legacy&&needsRoot&&<section className="mb-4"><button className={btn} onClick={()=>setRecovery(x=>!x)}>首次根钱包激活</button>{recovery&&<RootInvite/>}</section>}
 <section className="mb-5 flex flex-wrap gap-2"><button className={btn} disabled={w.connecting||w.verifying} onClick={()=>void w.connectAndVerifyWallet(true)}>验证管理员钱包（TON Proof）</button>{w.walletAddress&&<button className={btn} onClick={()=>void disconnect().catch(()=>{})}>断开钱包并清除管理会话</button>}<span className="text-sm text-zinc-400">{w.proofMessage}</span></section>
 {error&&<p role="alert">{error}</p>}
 {w.isWalletVerified?<Workspace key={w.walletVerification?.address} onClose={disconnect} legacy={legacy}/>:<p className="text-zinc-400">请完成独立管理员钱包身份验证。普通商城的钱包证明不授予后台权限。</p>}
 </>
}
// After passwordless login, do not mount the legacy challenge listener.
// The backend has already required real AAL2, a fresh signed proof and a
// live authorized workspace. Workspace RPCs continue to enforce all gates.
function FastSessionMfa({onVerified}:{onVerified:()=>Promise<void>}){
 const {rpc,run,capture}=useWorkspaceAuthority();
 const [open,setOpen]=useState(false),[code,setCode]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false),[factors,setFactors]=useState<{id:string;label:string}[]>([]),[factor,setFactor]=useState("");
 const [notice,setNotice]=useState("");
 async function prepare(){setOpen(true);setError("");setNotice("");try{const r=await run(async()=>supabase.auth.mfa.listFactors());if(r.error)throw r.error;const list=r.data.totp.filter(f=>f.status==="verified").map(f=>({id:f.id,label:f.friendly_name||"验证器"}));if(!list.length)throw Error("没有已验证的 TOTP 因子");setFactors(list);setFactor(list[0].id)}catch{setError("无法读取现有验证器，请重新登录。")}}
 async function verify(){if(busy||!factor||!/^[0-9]{6}$/.test(code))return;setBusy(true);setError("");try{if(capture().expected.aal!=="aal2")throw Error("请重新验证正式会话");const r=await run(()=>supabase.auth.mfa.challengeAndVerify({factorId:factor,code}),true);if(r.error)throw r.error;const status=await rpc("v4_ops_fast_session_status");if(status?.recent_mfa!==true||status?.verified!==true)throw Error("近期验证未确认");setNotice("已完成近期 MFA 验证，请重新提交敏感操作。服务器按真实验证时间判定有效期。");setCode("");setOpen(false);await onVerified()}catch{setError("验证未完成，请核对验证码。")}finally{setBusy(false)}}
 return <section className="rounded-lg border border-white/10 p-3 space-y-2"><p>日常会话最多12小时，无操作30分钟锁定。敏感操作需要最近5分钟原生 MFA，实际权限以服务器为准。</p><button className={btn} onClick={()=>void prepare()}>验证敏感操作（六位验证码）</button>{open&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void verify()}}>{factors.length>1&&<select className={inp} value={factor} onChange={e=>setFactor(e.target.value)}>{factors.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select>}<input className={inp} inputMode="numeric" autoComplete="one-time-code" placeholder="六位验证码" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,""))}/><button className={btn} disabled={busy||!factor||code.length!==6}>完成敏感操作验证</button></form>}{notice&&<p role="status" className="text-emerald-300">{notice}</p>}{error&&<p role="alert" className="text-red-300">{error}</p>}</section>
}
function PasswordlessWorkspace({admission,onExit}:{admission:AdminWalletAdmission;onExit:()=>Promise<void>}){
 return <AdminWorkspaceAuthority admission={admission}><Workspace onClose={onExit} fast={admission.fast===true} legacy={admission.actor==="0744f173-3f36-438f-b265-9cb3be95ad78"}/></AdminWorkspaceAuthority>;
}
export function AdminCenterPage(){
 const session=useAdminSession(),[params]=useSearchParams(),loc=useLocation();
 const recoveryRequested=params.get("recovery")==="1";
 const [leaveRecovery,setLeaveRecovery]=useState(false),[error,setError]=useState("");
 const actor=session.view.actor,admission=session.admission;
 async function logout(){setError("");try{await session.logout()}catch{setError("退出失败，请重试。")}}
 if(admission&&(!recoveryRequested||leaveRecovery))return <PasswordlessWorkspace key={JSON.stringify([admission.actor,admission.sessionKey,admission.sessionAal,admission.address,admission.fast,admission.walletOnly,loc.key])} admission={admission} onExit={logout}/>;
 const recovery=recoveryRequested&&actor&&!leaveRecovery;
 const page=<div className="space-y-5">
 {error&&<p role="alert" className="text-red-300">{error}</p>}
 {recovery?<><button className={btn} onClick={()=>setLeaveRecovery(true)}>返回钱包登录</button><AdsAdminMfa key={actor} client={supabase} title="邮箱恢复账户二次验证"><AdminWorkspaceAuthority key={loc.key}><AdminWalletGate legacy={actor==="0744f173-3f36-438f-b265-9cb3be95ad78"}/></AdminWorkspaceAuthority></AdsAdminMfa></>:<div className="max-w-xl space-y-3 p-2 text-sm text-[#929EAD]">
 {session.view.phase==="checking"?<p role="status">正在恢复管理工作区…</p>:session.view.phase==="retry"?<><p role="status">会话读取暂未完成，未主动退出。系统会自动重试，也可点击右上角连接钱包。</p><button className={btn} onClick={()=>void session.restore()}>重新读取</button></>:<p>请使用右上角 Connect TON 连接已授权管理员钱包。</p>}
 <Link className="text-xs text-[#929EAD] underline" to="/admin/login">邮箱恢复 / 首次员工激活</Link>
 </div>}
 </div>;
 return <AdminShell groups={[]} pending={session.view.phase!=="ready"} title="管理员工作台">{page}</AdminShell>;
}
