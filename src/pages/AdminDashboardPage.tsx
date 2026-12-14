import {V4NegotiationAdmin} from "../components/V4NegotiationAdmin";
import {V4ChainAdminControls} from "../components/V4ChainAdminControls";
import {V4AdminControls} from "../components/V4AdminControls";
import {useEffect,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {adminProducts} from "../lib/adminProducts";
type Overview={counts:number[];v4Binding:boolean;v4Released:boolean;observedAt:string};
const cards=[["全部商品","商品记录","/admin/manage-products"],["出售中","当前挂牌","/admin/manage-products"],["已售出","历史成交商品","/admin/manage-products"],["已下架","保留历史","/admin/manage-products"],["待人工交付","已付款订单","/admin/product-orders"],["待人工核对","托管订单异常","/admin/marketplace-orders"]];
const groups=[{title:"商品与运营",items:[["快速上传","单个及批量上传、循环出售期限","/admin/products"],["商品管理","分类、搜索、改价、下架及安全删除","/admin/manage-products"],["Premium 定价","管理订阅价格","/admin/premium-pricing"],["Ads 广告管理","官方轮播、广告审核、账户与优惠券","/admin/ads"]]},{title:"订单与资金",items:[["人工交付订单","核验及处理人工交付","/admin/product-orders"],["链上托管订单","订单、付款及结算记录","/admin/marketplace-orders"],["NFT 拍卖","竞价、退款、结算及官方频道播报","/admin/auctions"],["未上链频道","频道商品、交付凭证及异常订单核查","/admin/channels"],["Premium 订单","处理订阅订单","/admin/premium-orders"],["钱包与资金","现有钱包及手续费金库设置","/admin/wallet-settings"]]}];
export function AdminDashboardPage(){
 const [params]=useSearchParams();const section=params.get("section");
 const [data,setData]=useState<Overview|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError("");setData(null);void adminProducts({action:"overview"}).then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[revision]);
 if(section==="security")return <div className="space-y-5"><h1 className="text-2xl font-semibold">系统与安全</h1><V4AdminControls/><V4ChainAdminControls/><p className="text-sm text-[#929EAD]">实时 VPS 健康与服务重启尚未接通。</p><Link to="/admin/marketplace-v3-testnet" className="text-sky-300">测试网诊断</Link></div>;
 if(section==="negotiation")return <div className="space-y-5"><h1 className="text-2xl font-semibold">议价与收益</h1><V4NegotiationAdmin/></div>;
 return <div className="space-y-7"><header className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold tracking-widest text-sky-400">NFT MARKET / CONTROL CENTER</p><h1 className="mt-2 text-3xl font-semibold">管理员仪表盘</h1><p className="mt-2 text-sm text-zinc-400">统一查看商城运营、订单、资金与安全控制。</p></div><button className="rounded-lg border border-white/15 px-4 py-2 text-sm" disabled={loading} onClick={()=>setRevision(x=>x+1)}>刷新数据</button></header>
 {error&&<p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/5 p-4 text-sm text-red-200">统计暂不可用：{error}。不展示推测数值。</p>}
 <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards.map(([label,desc,url],i)=><Link key={label} to={url} className="rounded-2xl border border-white/10 bg-[#141923] p-5 hover:border-sky-400/40"><p className="text-sm text-zinc-400">{label}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{data?data.counts[i]:"—"}</p><p className="mt-2 text-xs text-zinc-500">{desc}</p></Link>)}</div>
 {data&&<p className="text-xs text-zinc-500">数据库统计时间：{new Date(data.observedAt).toLocaleString()}；不代表链上最终性。</p>}
 <p className="text-sm text-zinc-400">V4 绑定：{data?(data.v4Binding?"已配置":"未配置"):"未核验"} · V4 基础放行：{data?(data.v4Released?"已批准":"关闭"):"未核验"}</p>
 <div className="flex flex-wrap gap-3"><Link to="/admin/dashboard?section=security" className="rounded-lg border border-[#29323D] px-4 py-2">系统与安全</Link><Link to="/admin/dashboard?section=negotiation" className="rounded-lg border border-[#29323D] px-4 py-2">议价与收益</Link></div>
 {groups.map(g=><section key={g.title}><h2 className="mb-3 text-lg font-semibold">{g.title}</h2><div className="grid gap-3 sm:grid-cols-2">{g.items.map(([title,desc,url])=><Link key={url} to={url} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:border-sky-400/40"><p className="font-semibold">{title}</p><p className="mt-1 text-sm text-zinc-400">{desc}</p></Link>)}</div></section>)}
 <section className="rounded-xl border border-white/10 p-4 text-sm text-zinc-400"><h2 className="font-semibold text-white">系统与安全</h2><p className="mt-2">实时 VPS 健康和服务重启尚未接通。紧急控制使用独立双因素验证及审计记录（需要数据库安装）。现有测试网诊断可通过独立入口查看。</p><Link to="/admin/marketplace-v3-testnet" className="mt-3 inline-block text-sky-300">测试网诊断</Link></section>
 </div>
}
