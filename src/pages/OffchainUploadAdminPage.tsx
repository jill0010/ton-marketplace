import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useAdminWalletConfirmation} from "../components/useAdminWalletConfirmation";
import {supabase} from "../lib/supabase";
import {notifyOffchainCatalogChanged} from "../lib/offchain-asset-selection";
import {offchainUploadTypes,parseOffchainUploadHandle,validOffchainProposedPrice,type OffchainUploadType} from "../lib/admin-offchain-upload";

type Draft={
  id:string;asset_type:OffchainUploadType;username:string;title:string;
  proposed_price_gram:string|null;created_at:string;withdrawn_at:string|null;same_name_records:number;
  manual_version?:number|null;manual_price_gram?:string|null;manual_published_at?:string|null;manual_conflict?:boolean;manual_ownership_confirmed?:boolean;
};
const btn="rounded-lg border border-white/15 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-40";
const field="w-full rounded-lg border border-white/15 bg-[#151923] px-3 py-2.5 text-sm outline-none focus:border-sky-400";
const names:Record<OffchainUploadType,string>={channel:"频道",supergroup:"群组",bot:"Bot"};
export function OffchainUploadAdminPage(){
 const {walletOnly,confirmWallet}=useAdminWalletConfirmation();
 const [kind,setKind]=useState<OffchainUploadType>("channel"),[handle,setHandle]=useState(""),[title,setTitle]=useState(""),[price,setPrice]=useState("");
 const [filter,setFilter]=useState("all"),[query,setQuery]=useState(""),[search,setSearch]=useState(""),[page,setPage]=useState(0),[revision,setRevision]=useState(0);
 const [items,setItems]=useState<Draft[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[readError,setReadError]=useState(""),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [withdraw,setWithdraw]=useState<Draft|null>(null);
 const [publishing,setPublishing]=useState<Draft|null>(null),[manualPrice,setManualPrice]=useState(""),[authorized,setAuthorized]=useState(false);
 const pending=useRef<{id:string;fingerprint:string}|null>(null);
 useEffect(()=>{
  let active=true;
  setLoading(true);setReadError("");setItems([]);
  void (async()=>{
   try {
    const {data,error}=await supabase.rpc("v4_admin_offchain_intake_list",{p_type:filter,p_query:search,p_offset:page*30});
    if(!active)return;
    if(error||!Array.isArray(data?.items))throw Error("暂时无法读取登记台账，请检查管理员权限或增量部署状态。");
    setItems(data.items);
   }catch(e){if(active)setReadError(e instanceof Error?e.message:"登记台账读取失败，请刷新重试。")}
   finally{if(active)setLoading(false)}
  })();
  return()=>{active=false};
 },[filter,search,page,revision]);
 async function save(){
  if(busy)return;
  const username=parseOffchainUploadHandle(handle),proposed=price.trim();
  if(!username){setError("请输入公开 @用户名 或 https://t.me/用户名 链接。");return}
  if(!validOffchainProposedPrice(proposed)){setError("拟售价必须大于 0，且最多保留 9 位小数。");return}
  const fingerprint=JSON.stringify([kind,username,title.trim(),proposed]);
  const prior=pending.current;
  const ticket=prior&&prior.fingerprint===fingerprint?prior:{id:crypto.randomUUID(),fingerprint};
  pending.current=ticket;const id=ticket.id;
  setBusy(true);setMessage("");setError("");
  try{
   if(walletOnly)await confirmWallet();
   const {data,error}=await supabase.rpc("v4_admin_offchain_intake_save",{p_id:id,p_type:kind,p_username:username,p_title:title.trim(),p_price:proposed||null});
   if(error||!["saved","duplicate"].includes(data))throw Error("登记未获确认，请检查签名、权限或部署状态后刷新。");
   if(data==="duplicate"){setError("该用户名已有未撤销的登记草稿，请先在台账中核对。");setRevision(x=>x+1);return}
   pending.current=null;setHandle("");setTitle("");setPrice("");setMessage("已保存未上链资产登记草稿，未公开挂牌、未核验所有权。");
   setFilter("all");setQuery("");setSearch("");setPage(0);setRevision(x=>x+1);
  }catch(e){setError(e instanceof Error?e.message:"登记结果未知，请刷新核对。")}finally{setBusy(false)}
 }
 async function publishManual(){
  if(!publishing||busy||!authorized)return;
  const amount=manualPrice.trim();
  if(!amount||!validOffchainProposedPrice(amount)){setError("请输入有效的正数售价。");return}
  setBusy(true);setError("");setMessage("");
  try{
   if(walletOnly)await confirmWallet();
   const {data,error}=await supabase.rpc("v4_admin_offchain_manual_publish_verified",{p_id:publishing.id,p_price:amount,p_authorized:true,p_ownership_verified:true});
   if(error)throw Error("未获发布确认，请检查管理员签名及部署状态。");
   if(data==="conflict")throw Error("存在同名正式挂牌、订单或运营限制，无法重复发布。");
   if(data!=="published")throw Error("登记已撤销或不可用，请刷新。");
   notifyOffchainCatalogChanged();setPublishing(null);setMessage("管理员已人工确认所有权并签名发布；商城统一展示，不开放交易。");setRevision(x=>x+1);
  }catch(e){setError(e instanceof Error?e.message:"发布未确认")}finally{setBusy(false)}
 }
 async function revokeDraft(){
  if(!withdraw||busy)return;
  setBusy(true);setError("");setMessage("");
  try{
   if(walletOnly)await confirmWallet();
   const {data,error}=await supabase.rpc("v4_admin_offchain_intake_withdraw",{p_id:withdraw.id});
   if(error||data!==true)throw Error("撤销未获确认，请刷新核对。");
   notifyOffchainCatalogChanged();setWithdraw(null);setMessage("登记及其人工展示已撤销，原客户正式资产和订单未被修改。");setRevision(x=>x+1);
  }catch(e){setError(e instanceof Error?e.message:"撤销失败")}finally{setBusy(false)}
 }
 return <div className="max-w-5xl space-y-6">
  <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold">管理员未上链资产上传</h1><p className="mt-2 text-sm text-zinc-400">管理员登记频道、公开群组或 Bot 后，可独立发布人工交付商品，无需普通客户钱包或 Telegram 所有者确权。</p></div><Link className={btn} to="/admin/channels">原频道与群组台账</Link></header>
  <form className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5" onSubmit={e=>{e.preventDefault();void save()}}>
   <div className="flex flex-wrap gap-2" role="group" aria-label="资产类型">{offchainUploadTypes.map(([value,label])=><button key={value} type="button" disabled={busy} aria-pressed={kind===value} onClick={()=>setKind(value)} className={btn+(kind===value?" border-sky-400 bg-sky-500/20 text-sky-100":"")}>{label}</button>)}</div>
   <label className="block text-sm">Telegram 公开标识<input className={field+" mt-2"} value={handle} onChange={e=>setHandle(e.target.value)} placeholder="@用户名 或 https://t.me/用户名" maxLength={128} required disabled={busy}/></label>
   <label className="block text-sm">登记名称（可选）<input className={field+" mt-2"} value={title} onChange={e=>setTitle(e.target.value)} maxLength={255} placeholder="频道、群组或 Bot 名称" disabled={busy}/></label>
   <label className="block text-sm">拟售价（GRAM，可选）<input className={field+" mt-2"} value={price} onChange={e=>setPrice(e.target.value)} maxLength={20} inputMode="decimal" placeholder="仅草稿参考，发布时可调整" disabled={busy}/></label>
   <p className="rounded-lg border border-amber-500/30 bg-amber-400/5 p-3 text-sm text-amber-200">{kind==="bot"?"Bot 用户名不能证明所有权。请勿输入 Bot Token；管理员需确认已获合法销售授权后另行发布。":"管理员登记不代表所有权。人工交付发布不要求客户确权，但必须由管理员确认销售授权；普通客户仍沿用原确权流程。"} 登记不开放收款、交易、交付或退款。</p>
   <button className="w-full rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-semibold hover:bg-sky-600 disabled:opacity-40" disabled={busy||loading||!!readError}>{busy?"正在确认…":"保存登记草稿"}</button>
  </form>
  {message&&<p role="status" className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</p>}
  {error&&<p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}
  <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">未上链资产登记台账</h2><Link className={btn} to="/offchain">前往官网资产确权</Link></div>
   <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();setPage(0);setSearch(query.trim().replace(/^@/,""));setRevision(x=>x+1)}}>
    <select aria-label="资产类型筛选" className="rounded-lg border border-white/15 bg-[#151923] p-2 text-sm" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}} disabled={busy}><option value="all">全部类型</option>{offchainUploadTypes.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
    <input aria-label="搜索登记" className={field+" min-w-0 flex-1"} value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索用户名或登记名称" maxLength={128}/>
    <button className={btn} disabled={loading||busy}>搜索 / 刷新</button>
   </form>
   {readError?<p role="alert" className="text-sm text-red-200">{readError}</p>:loading?<p role="status" className="text-sm text-zinc-400">读取中…</p>:!items.length?<p className="rounded-lg border border-white/10 p-5 text-center text-sm text-zinc-400">暂无登记记录</p>:items.slice(0,30).map(item=><article key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
    <div className="min-w-0 flex-1"><p className="break-all font-semibold">@{item.username} <span className="text-xs text-zinc-400">{names[item.asset_type]}</span></p><p className="break-words text-sm text-zinc-300">{item.title||"未填写名称"}</p><p className="mt-1 text-xs text-zinc-400">{item.withdrawn_at?"已撤销":item.manual_version?(item.manual_conflict?"人工展示暂停":item.manual_ownership_confirmed?"人工核验已确认":"待人工确认所有权"):"待发布草稿"} · {item.manual_price_gram?item.manual_price_gram+" GRAM（人工）":item.proposed_price_gram?item.proposed_price_gram+" GRAM（拟定）":"未定价"} · {new Date(item.created_at).toLocaleString()}</p>
     {item.same_name_records>0&&<p className="mt-1 text-xs text-sky-200">正式台账有同名同类记录；须以实际所有权核验为准。</p>}</div>
    {item.same_name_records>0&&<Link className={btn} to="/admin/channels">查看正式台账</Link>}
    {!item.withdrawn_at&&<>{item.manual_conflict!==undefined&&<button className={btn+" text-sky-200"} disabled={busy||item.manual_conflict===true} onClick={()=>{setPublishing(item);setManualPrice(item.manual_price_gram??item.proposed_price_gram??"");setAuthorized(false);setError("")}}>{item.manual_version?"改价 / 重新确认":"发布（人工交付）"}</button>}<button className={btn+" text-amber-200"} disabled={busy} onClick={()=>{setWithdraw(item);setError("")}}>{item.manual_version?"撤销人工挂牌":"撤销草稿"}</button></>}
   </article>)}
   <div className="flex items-center justify-center gap-2"><button className={btn} disabled={page===0||busy||loading} onClick={()=>setPage(x=>x-1)}>上一页</button><span className="text-sm text-zinc-400">第 {page+1} 页</span><button className={btn} disabled={items.length<=30||busy||loading} onClick={()=>setPage(x=>x+1)}>下一页</button></div>
  </section>
  {publishing&&<div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"><section role="dialog" aria-modal="true" aria-label="确认人工交付发布" className="w-full max-w-md space-y-4 rounded-xl border border-white/15 bg-[#171c26] p-5"><h2 className="text-lg font-semibold">发布 @{publishing.username}（{names[publishing.asset_type]}）</h2>{publishing.title&&<p className="break-words text-sm text-zinc-300">{publishing.title}</p>}<label className="block text-sm">售价（GRAM）<input value={manualPrice} onChange={e=>setManualPrice(e.target.value)} inputMode="decimal" maxLength={20} className={field+" mt-2"} disabled={busy}/></label><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={authorized} onChange={e=>setAuthorized(e.target.checked)} disabled={busy}/>我已人工核实该商品的所有权，并确认已获该商品的合法销售授权，承担人工交付责任。</label><p className="text-sm text-amber-200">通过管理员签名记录人工核验，公开商品统一显示所有权已验证；不开放预订、付款、交付或退款。</p>{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}<div className="flex justify-end gap-2"><button className={btn} disabled={busy} onClick={()=>setPublishing(null)}>取消</button><button className={btn+" bg-sky-700"} disabled={busy||!authorized} onClick={()=>void publishManual()}>确认发布</button></div></section></div>}
  {withdraw&&<div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"><section role="dialog" aria-modal="true" aria-label="确认撤销草稿" className="w-full max-w-md space-y-4 rounded-xl border border-white/15 bg-[#171c26] p-5"><h2 className="text-lg font-semibold">撤销 @{withdraw.username} 的登记？</h2><p className="text-sm text-zinc-300">保留审计记录，撤销该登记及其人工展示；不会下架或删除其他正式资产，不会修改订单。</p>{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}<div className="flex justify-end gap-2"><button className={btn} disabled={busy} onClick={()=>setWithdraw(null)}>取消</button><button className={btn+" bg-amber-800"} disabled={busy} onClick={()=>void revokeDraft()}>确认撤销</button></div></section></div>}
 </div>;
}

