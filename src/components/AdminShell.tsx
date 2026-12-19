import {createContext,Suspense,useContext,useEffect,useLayoutEffect,useMemo,useState,type ReactNode} from "react";
import {Link,useLocation,useOutlet,useNavigate} from "react-router-dom";
import {AdminWalletLogin} from "./AdminWalletLogin";
import {supabase} from "../lib/supabase";
import {AdminWalletToolbar} from "./AdminWalletToolbar";
import {AdminSessionProvider,useAdminSession} from "./AdminSessionProvider";
import {RouteErrorBoundary} from "./RouteErrorBoundary";
import {adminNativeScope,type AdminNativeScope} from "../lib/admin-native-scope";
import {sameAdminAuthority} from "../lib/admin-operation-scope";
import {subscribeAdminInvalidation} from "../lib/admin-auth-coordination.mjs";
export type AdminNavItem={label:string;to:string;icon:string;badge?:number};
export type AdminNavGroup={label:string;items:AdminNavItem[]};
const item=(label:string,to:string,icon:string):AdminNavItem=>({label,to,icon});
const workspace=(section:string)=>"/admin/tasks"+(section==="tasks"?"":"?section="+section);
export function adminNavigation(root:boolean,scopes:string[],legacy:boolean):AdminNavGroup[]{
 const has=(scope:string)=>root||scopes.includes(scope);
 return [
 {label:"工作中心",items:[item("总待办中心",workspace("tasks"),"待"),item("运营总览",legacy?"/admin/dashboard":workspace("overview"),"览")]},
 {label:"业务管理",items:legacy?[item("商品中心","/admin/manage-products","商"),item("交易中心","/admin/marketplace-orders","链"),item("频道与群组","/admin/channels","频"),item("拍卖管理","/admin/auctions","拍"),item("Premium","/admin/premium-orders","P"),item("Ads 管理","/admin/ads","A"),item("议价与收益","/admin/dashboard?section=negotiation","议")]:[]},
 {label:"运营管理",items:[...(has("bots:read")?[item("双 Bot 控制中心",workspace("bots"),"B"),item("推广与奖励",workspace("growth"),"奖")]:[]),...(has("language:read")?[item("语言与翻译",workspace("language"),"译")]:[])]},
 {label:"高级管理",items:[...(legacy?[item("资金管理","/admin/wallet-settings","资"),item("系统与安全","/admin/dashboard?section=security","安"),item("测试网诊断","/admin/marketplace-v3-testnet","测")]:[]),...(root?[item("员工与权限",workspace("staff"),"员")]:[]),item("账户与通知设置",workspace("account"),"设"),...(root?[item("历史处理记录",workspace("history"),"史")]:[])]}
 ].filter(g=>g.items.length>0);
}
function exactNav(to:string,path:string,search:string){
 const [p,q=""]=to.split("?");if(p!==path)return false;
 const a=new URLSearchParams(q),b=new URLSearchParams(search);
 for(const key of ["section","view","upload"]){let x=a.get(key)??"",y=b.get(key)??"";if(key==="section"&&p==="/admin/tasks"){if(x==="tasks")x="";if(y==="tasks")y=""}if(key==="view"&&p==="/admin/ads"){x=x||"review";y=y||"review"}if(key==="view"&&p==="/admin/tasks"&&a.get("section")==="bots"){x=x||"internal";y=y||"internal"}if(x!==y)return false}
 return true;
}
export function navActive(to:string,path:string,search:string){
 if(to==="/admin/manage-products"&&["/admin/products","/admin/offchain-upload"].includes(path))return true;
 if(to==="/admin/marketplace-orders"&&path==="/admin/product-orders")return true;
 if(to==="/admin/premium-orders"&&path==="/admin/premium-pricing")return true;
 if(to==="/admin/tasks?section=bots"&&path==="/admin/tasks"&&new URLSearchParams(search).get("section")==="bots")return true;
 if(to==="/admin/ads"&&path==="/admin/ads")return true;
 if(to==="/admin/wallet-settings"&&path==="/admin/wallet-settings")return true;
 if(to==="/admin/marketplace-orders"&&path==="/admin/marketplace-orders")return true;
 return exactNav(to,path,search);
}
function subnav(path:string,search:string,groups:AdminNavGroup[]):AdminNavItem[]{
 const links=groups.flatMap(g=>g.items),has=(to:string)=>links.some(i=>i.to===to);
 if(has("/admin/manage-products")&&["/admin/manage-products","/admin/products","/admin/offchain-upload"].includes(path))return [item("商品列表","/admin/manage-products",""),item("单个上传","/admin/products",""),item("批量上传","/admin/products?upload=batch",""),item("未上链资产上传","/admin/offchain-upload","")];
 if(has("/admin/marketplace-orders")&&["/admin/marketplace-orders","/admin/product-orders"].includes(path))return [item("链上交易","/admin/marketplace-orders",""),item("人工交付","/admin/product-orders",""),item("V4主网观察","/admin/marketplace-orders?view=v4","")];
 if(has("/admin/wallet-settings")&&path==="/admin/wallet-settings")return [item("钱包配置","/admin/wallet-settings",""),item("托管钱包充值","/admin/wallet-settings?view=deposit","")];
 if(has("/admin/premium-orders")&&["/admin/premium-orders","/admin/premium-pricing"].includes(path))return [item("订单管理","/admin/premium-orders",""),item("套餐定价","/admin/premium-pricing","")];
 if(has("/admin/ads")&&path==="/admin/ads")return [["review","广告审核"],["official","官方推广"],["media","素材库"],["moderation","举报与规则"],["accounts","广告账户"],["billing","计费设置"],["compensation","历史补偿"],["readiness","放行状态"]].map(([v,l])=>item(l,"/admin/ads?view="+v,""));
 if(has("/admin/tasks?section=bots")&&path==="/admin/tasks"&&new URLSearchParams(search).get("section")==="bots")return [item("内部 Bot","/admin/tasks?section=bots&view=internal",""),...(has("/admin/tasks?section=staff")?[item("客户 Bot","/admin/tasks?section=bots&view=customer","")]:[]),item("消息模板","/admin/tasks?section=bots&view=templates","")];
 return [];
}
type FrameProps={groups:AdminNavGroup[];title:string;actions?:ReactNode;status?:ReactNode;pending?:boolean};
type RegisteredFrame=FrameProps&{locationKey:string};
const FrameContext=createContext<((frame:RegisteredFrame)=>void)|null>(null);
export function AdminShell({children,...props}:FrameProps&{children:ReactNode}){
 const register=useContext(FrameContext),loc=useLocation();
 useLayoutEffect(()=>{register?.({...props,locationKey:loc.key})},[register,loc.key,props.groups,props.title,props.actions,props.status,props.pending]);
 return register?<>{children}</>:<AdminFrame {...props}>{children}</AdminFrame>;
}
export function AdminShellHost(){return <RouteErrorBoundary admin><AdminSessionProvider><AdminShellHostInner/></AdminSessionProvider></RouteErrorBoundary>}
function AdminShellHostInner(){
 const loc=useLocation(),outlet=useOutlet(),navigate=useNavigate();
 const session=useAdminSession();
 const [logoutError,setLogoutError]=useState("");
 const signOut=()=>{setLogoutError("");void session.logout().catch(()=>setLogoutError("退出未确认，请重试。"))};
 const stableOutlet=outlet;
 const [frame,setFrame]=useState<RegisteredFrame|null>(null);
 const register=useMemo(()=>(next:RegisteredFrame)=>setFrame(old=>({...next,groups:next.pending&&next.groups.length===0?old?.groups??[]:next.groups})),[]);
 useEffect(()=>{
  let previous:AdminNativeScope|null=null;
  let off=()=>{};
  try{off=subscribeAdminInvalidation(()=>{previous=null;setFrame(null)})}catch{/* Mutation coordinator still fails closed. */}
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
   const next=adminNativeScope(session,Date.now());
   if(event==="SIGNED_OUT"||!next||!sameAdminAuthority(previous,next))setFrame(null);
   previous=next;
  });
  return()=>{off();subscription.unsubscribe()};
 },[]);
 const current=frame?.locationKey===loc.key?frame:null;
 // Keep only the navigation labels during a transition, never old session actions,
 // balances, task contents or permissions as authorization for the destination.
 const groups=frame?.groups??[];
 const title=current?.title??groups.flatMap(g=>g.items).find(i=>navActive(i.to,loc.pathname,loc.search))?.label??"管理员工作台";
 return <FrameContext.Provider value={register}><AdminFrame groups={groups} title={title} actions={session.view.phase==="checking"&&!session.admission?<span role="status" className="rounded-md border border-[#29323D] px-3 py-2 text-sm text-[#929EAD]">正在恢复会话…</span>:session.admission?<AdminWalletToolbar address={session.admission.address} onDisconnect={signOut}/>:<AdminWalletLogin compact onBegin={session.beginLogin} onFinish={session.finishLogin} onSuccess={a=>{session.accept(a);if(new URLSearchParams(loc.search).get("recovery")==="1")navigate("/admin/tasks",{replace:true})}}/>} status={current?.status}>{logoutError&&<p role="alert" className="mb-3 text-sm text-red-300">{logoutError}</p>}<Suspense fallback={<div role="status" className="rounded-lg border border-[#29323D] bg-[#141A23] p-5 text-sm text-[#929EAD]">正在加载工作区…</div>}>{stableOutlet}</Suspense></AdminFrame></FrameContext.Provider>;
}
function AdminFrame({groups,title,actions,status,children}:FrameProps&{children:ReactNode}){
 const loc=useLocation(),[collapsed,setCollapsed]=useState(()=>{try{return sessionStorage.getItem("freegment-admin-nav-collapsed")==="1"}catch{return false}}),[mobile,setMobile]=useState(false),[query,setQuery]=useState(""),[hidden,setHidden]=useState<string[]>([]);
 useEffect(()=>{setMobile(false);setQuery("");},[loc.pathname,loc.search]);
 useEffect(()=>{if(!mobile)return;const close=(e:KeyboardEvent)=>{if(e.key==="Escape")setMobile(false)};window.addEventListener("keydown",close);return()=>window.removeEventListener("keydown",close)},[mobile]);
 const tabs=subnav(loc.pathname,loc.search,groups);
 useEffect(()=>{try{sessionStorage.setItem("freegment-admin-nav-collapsed",collapsed?"1":"0")}catch{/* preference only */}},[collapsed]);
 const filtered=groups.map(g=>({...g,items:g.items.filter(i=>i.label.toLowerCase().includes(query.trim().toLowerCase()))})).filter(g=>g.items.length);
 const nav=<><div className="flex h-16 shrink-0 items-center justify-between border-b border-[#29323D] px-3"><Link to="/admin/tasks" className="min-w-0 font-semibold tracking-wide text-[#F1F4F8]" title="FREEGMENT ADMIN">{collapsed&&!mobile?"F":"FREEGMENT"}<span className={collapsed&&!mobile?"sr-only":"block text-[10px] tracking-widest text-[#929EAD]"}>ADMIN CENTER</span></Link><button type="button" className="hidden rounded p-2 text-[#929EAD] hover:bg-white/5 lg:block" aria-label={collapsed?"展开导航":"折叠导航"} onClick={()=>setCollapsed(v=>!v)}>{collapsed?"»":"«"}</button><button type="button" className="lg:hidden p-2" onClick={()=>setMobile(false)} aria-label="关闭导航">×</button></div><div className="min-h-0 flex-1 overflow-y-auto p-2 [scrollbar-width:thin] [scrollbar-color:#29323D_transparent]">{filtered.map(g=><div key={g.label} className="mb-4"><button type="button" className={(collapsed&&!mobile?"sr-only":"flex w-full items-center justify-between px-3 py-2 text-xs text-[#929EAD]")} onClick={()=>setHidden(old=>old.includes(g.label)?old.filter(x=>x!==g.label):[...old,g.label])} aria-expanded={!hidden.includes(g.label)||!!query||collapsed}>{g.label}<span>{hidden.includes(g.label)?"＋":"−"}</span></button>{(!hidden.includes(g.label)||query||collapsed)&&<div className="grid gap-1">{g.items.map(i=><Link key={i.to} to={i.to} title={i.label} aria-current={navActive(i.to,loc.pathname,loc.search)?"page":undefined} className={"flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm "+(navActive(i.to,loc.pathname,loc.search)?"bg-[#2589C7]/20 text-[#F1F4F8] ring-1 ring-inset ring-[#2589C7]/50":"text-[#929EAD] hover:bg-white/5 hover:text-[#F1F4F8]")}><span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-current text-[10px]">{i.icon}</span><span className={collapsed&&!mobile?"sr-only":"flex-1"}>{i.label}</span>{i.badge!==undefined&&i.badge>0&&(!collapsed||mobile)&&<span className="rounded bg-[#29323D] px-1.5 text-xs">{i.badge}</span>}</Link>)}</div>}</div>)}{!filtered.length&&query&&<p className="px-3 text-xs text-[#929EAD]">无匹配功能</p>}</div></>;
 return <div className={"min-h-svh bg-[#0B0D12] text-[#F1F4F8] lg:grid "+(collapsed?"lg:grid-cols-[64px_minmax(0,1fr)]":"lg:grid-cols-[240px_minmax(0,1fr)]")}><aside className="sticky top-0 hidden h-svh flex-col border-r border-[#29323D] bg-[#11161F] lg:flex">{nav}</aside>{mobile&&<div className="fixed inset-0 z-50 lg:hidden"><button className="absolute inset-0 bg-black/70" aria-label="关闭导航遮罩" onClick={()=>setMobile(false)}/><aside role="dialog" aria-modal="true" aria-label="管理员导航" className="relative flex h-full w-[min(85vw,300px)] flex-col border-r border-[#29323D] bg-[#11161F]"><div className="p-3"><input autoFocus aria-label="搜索导航功能" value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索功能…" className="w-full rounded-md border border-[#29323D] bg-[#19212C] p-2 text-sm"/></div>{nav}</aside></div>}<div className="min-w-0"><header className="sticky top-0 z-30 border-b border-[#29323D] bg-[#11161F]"><div className="flex min-h-16 flex-wrap items-center gap-3 px-4 py-2 lg:px-6"><button type="button" className="rounded border border-[#29323D] px-3 py-2 lg:hidden" onClick={()=>setMobile(true)} aria-label="打开导航">☰</button><strong className="mr-auto text-base">{title}</strong><input aria-label="搜索后台功能" placeholder="搜索功能…" value={query} onChange={e=>{setQuery(e.target.value);if(window.innerWidth<1024)setMobile(true)}} className="w-32 rounded-md border border-[#29323D] bg-[#19212C] px-3 py-2 text-sm sm:w-44"/><Link to="/admin/tasks" className="rounded-md border border-[#29323D] px-3 py-2 text-sm">待办</Link><Link to="/" className="text-sm text-[#929EAD] hover:text-white">商城</Link>{actions??<AdminWalletToolbar/>}</div>{status&&<div className="border-t border-[#29323D] px-4 py-2 text-xs text-[#929EAD] lg:px-6">{status}</div>}{tabs.length>0&&<nav aria-label="业务分类" className="flex gap-2 overflow-x-auto border-t border-[#29323D] px-4 py-2 lg:px-6">{tabs.map(t=><Link key={t.to} to={t.to} aria-current={exactNav(t.to,loc.pathname,loc.search)?"page":undefined} className={"shrink-0 rounded px-3 py-2 text-sm "+(exactNav(t.to,loc.pathname,loc.search)?"bg-[#2589C7]/20 text-white":"text-[#929EAD] hover:text-white hover:bg-white/5")}>{t.label}</Link>)}</nav>}</header><main className="mx-auto w-full min-w-0 p-4 lg:p-6">{children}</main></div></div>;
}
