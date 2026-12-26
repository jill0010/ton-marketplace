import type {W04WriteHold,WriteIntent} from "../lib/w04-write-hold";
import {useRef,useState} from "react";
import {Address} from "@ton/core";
import {officialManagementOperations,type OfficialManagementOperation,type OfficialProductApi,type OfficialUploadItem,type OfficialProductKind,type OfficialManagementRow,type OfficialManagementPage} from "../lib/w04OfficialProducts";
import {parseOfficialInput,exactOfficialResolutions,type OfficialInputTarget} from "../lib/w04OfficialIdentifier";

type Row={id:number;kind:OfficialProductKind;identifier:string;description:string;mode:"fixed_gram"|"anchored_usdt";amount:string};
const labels:Record<OfficialProductKind,string>={username:"用户名",phone_number:"+888 号码",gift:"礼物",channel:"频道",group:"群组",bot:"Bot（确权暂未开放）"};
const blank=(id:number):Row=>({id,kind:"username",identifier:"",description:"",mode:"fixed_gram",amount:""});
const field="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-zinc-100";
type Prepared={kind:OfficialProductKind;target:OfficialInputTarget;metadata:OfficialUploadItem["metadata"]};
function input(row:Row):Prepared{
 const target=parseOfficialInput(row.kind,row.identifier,address=>{
  const parsed=Address.parseFriendly(address);
  if(parsed.isTestOnly)throw Error("请输入 TON 主网 NFT 地址。");
  return parsed.address.toRawString();
 });
 const scale=row.mode==="fixed_gram"?9:6;
 const amount=row.amount.trim(),match=amount.match(new RegExp("^(0|[1-9][0-9]{0,9})(?:\\.([0-9]{1,"+scale+"}))?$"));
 if(!match)throw Error("价格格式无效，请输入正数并保留允许的小数位。");
 const units=BigInt(match[1])*10n**BigInt(scale)+BigInt((match[2]??"").padEnd(scale,"0"));
 if(units<=0n||units>1000000000n*10n**BigInt(scale))throw Error("价格必须大于 0 且不超过 10 亿。");
 return {target,kind:row.kind,metadata:{description:row.description,price:{mode:row.mode,amount}}};
}
const known:Record<string,string>={INVALID_REQUEST:"资料格式不符合要求，整批未挂牌。",FORBIDDEN:"当前会话未通过管理员授权，整批未挂牌。",BOT_OWNERSHIP_HOLD:"Bot 确权暂未开放，整批未挂牌。",OWNERSHIP_OR_SALE_RIGHT_HOLD:"至少一件确权或销售授权未通过，整批未挂牌。",UPLOAD_OR_INVENTORY_CONFLICT:"商品已占用、权限或库存核验失败，整批未挂牌。",W04_NOT_ACTIVATED:"官方商品上传接口尚未激活。",IDENTIFIER_RESOLUTION_HOLD:"至少一件商品无法唯一定位或标识已变化。请核对商品及销售授权，必要时输入 NFT 地址或 chat ID。整批未挂牌。"};
const hints:Record<OfficialProductKind,string>={username:"@用户名 / t.me 链接 / NFT 地址",phone_number:"+888 号码 / NFT 地址",gift:"t.me/nft/礼物链接 / NFT 地址",channel:"@频道 / t.me 链接 / chat ID",group:"@群组 / t.me 链接 / chat ID",bot:"暂未开放"};
type Listing={assetKey:string;state:string;version?:number;productId?:string|null;product?:{name?:string}|null};
function exactRows(rows:unknown[],keys:string[]):Listing[]{
 const result=rows as Listing[];
 if(result.length!==keys.length||new Set(result.map(r=>r?.assetKey)).size!==keys.length||result.some(r=>!r||!keys.includes(r.assetKey)))throw Error("COMMIT_UNKNOWN_HOLD");
 return result;
}
// Backend remains the only authorization, ownership, price and CAS authority.
function decimalFromUnits(r:OfficialManagementRow){
 if(!r.priceMode||!r.priceUnits||!/^[0-9]+$/.test(r.priceUnits))return "";
 const scale=r.priceMode==="fixed_gram"?9:6,v=r.priceUnits.padStart(scale+1,"0");
 return v.slice(0,-scale)+"."+v.slice(-scale);
}
const states:Record<OfficialManagementRow["state"],string>={draft:"草稿",held:"库存保留",listed:"已挂牌",unavailable:"当前不可售",delisted:"已下架"};
export function OfficialProductUploadPanel({api,writeHold,blocked=false,readOnly=false}:{api:OfficialProductApi;writeHold?:W04WriteHold;blocked?:boolean;readOnly?:boolean}){
 const {uploadOfficialProducts,readOfficialListings,resolveOfficialProductIdentifiers}=api;
 const [rows,setRows]=useState<Row[]>([blank(1)]),seq=useRef(1);
 const busy=useRef(false),[running,setRunning]=useState(false),[message,setMessage]=useState(""),[result,setResult]=useState<Listing[]>([]);
 const [hold,setHold]=useState<string[]|null>(null);
 const [page,setPage]=useState<OfficialManagementPage|null>(null),[selected,setSelected]=useState<OfficialManagementRow|null>(null);
 const [editDescription,setEditDescription]=useState(""),[editMode,setEditMode]=useState<Row["mode"]>("fixed_gram"),[editAmount,setEditAmount]=useState("");
 const [manageUnknown,setManageUnknown]=useState<string|null>(null);
 const locked=readOnly||blocked||running||hold!==null||manageUnknown!==null;
 const guarded=<T,>(intent:WriteIntent,work:()=>Promise<T>)=>writeHold?writeHold.run(intent,work):work();
 const change=(id:number,next:Partial<Row>)=>setRows(prev=>prev.map(r=>r.id===id?{...r,...next}:r));
 async function submit(saveOnly=false){
  if(readOnly||blocked||busy.current||hold||manageUnknown)return;
  let prepared:Prepared[];
  try{prepared=rows.map(input);if(new Set(prepared.map(x=>x.target.assetKey??x.kind+":"+x.target.identifier)).size!==prepared.length)throw Error("同一商品不能重复上传。");}
  catch(e){setMessage(e instanceof Error?e.message:"请检查商品资料。");return;}
  let keys:string[]=[],mutationStarted=false;
  busy.current=true;setRunning(true);setMessage("");setResult([]);
  try{
   const locators=prepared.flatMap(x=>x.target.identifier!==undefined?[{kind:x.kind,identifier:x.target.identifier}]:[]);
   const resolved=locators.length?exactOfficialResolutions(await resolveOfficialProductIdentifiers(locators),locators):new Map<string,string>();
   const items:OfficialUploadItem[]=prepared.map(x=>{
    const assetKey=x.target.assetKey??resolved.get(x.kind+":"+x.target.identifier);
    if(!assetKey)throw Error("IDENTIFIER_RESOLUTION_HOLD");
    return {assetKey,kind:x.kind,...(x.target.identifier!==undefined?{identifier:x.target.identifier}:{}),metadata:x.metadata};
   });
   keys=items.map(x=>x.assetKey);
   if(new Set(keys).size!==keys.length){setMessage("同一商品不能重复上传，整批未挂牌。");return;}
   // Resolution is read-only. Preserve canonical keys before the only write
   // so ambiguous results never cause an automatic upload retry.
   mutationStarted=true;
   const ack=await guarded({action:saveOnly?"save_drafts":"upload_products",items:keys.map(assetKey=>({assetKey,expectedVersion:0}))},async()=>{
    const result=exactRows(await (saveOnly?api.saveOfficialDrafts(items.map(x=>({...x,expectedVersion:0}))):uploadOfficialProducts(items)),keys);
    if(result.some(r=>saveOnly?r.state!=="draft"||r.version!==1:r.state!=="listed"||!r.productId))throw Error("COMMIT_UNKNOWN_HOLD");
    return result;
   });
   setResult(ack);setRows([blank(++seq.current)]);setMessage(saveOnly?`已保存 ${ack.length} 件草稿，未挂牌。`:`已原子挂牌 ${ack.length} 件商品。`);
   setPage(null);setSelected(null);
  }catch(e){
   const code=e instanceof Error?e.message:"";
   if(Object.hasOwn(known,code))setMessage(known[code]);
   else if(!mutationStarted)setMessage("暂时无法定位商品，未提交任何挂牌操作。请核对标识或稍后再试。");
   else if(saveOnly){setManageUnknown(keys.join("、"));setMessage("草稿保存结果未确认。已暂停写入，请通过只读列表核对，不自动重试。");}
   else{setHold(keys);setMessage("提交结果未确认。已暂停再次提交，请查询这批商品的精确状态。");}
  }finally{busy.current=false;setRunning(false);}
 }
 async function reconcile(){
  if(readOnly||!hold||busy.current)return;
  busy.current=true;setRunning(true);
  try{
   const found=exactRows(await readOfficialListings(hold),hold);
   setResult(found);
   if(found.every(r=>r.state==="listed"||r.state==="unavailable")&&found.every(r=>r.productId)){
    setMessage("已查到全部商品记录，不需要重复上传。");setRows([blank(++seq.current)]);setHold(null);
   }else setMessage("尚未确认整批结果，保持暂停，不自动重新上传。");
  }catch{setMessage("暂时无法核对状态，未重新上传。");}
  finally{busy.current=false;setRunning(false);}
 }
 async function loadList(afterKey:string|null=null){
  if(busy.current)return;
  busy.current=true;setRunning(true);setMessage("");
  try{setPage(await api.listOfficialProducts(afterKey));setSelected(null);}
  catch{setMessage("无法读取商品列表，请检查管理权限与接口状态。")}
  finally{busy.current=false;setRunning(false)}
 }
 function select(row:OfficialManagementRow){
  if(locked)return;
  setSelected(row);setEditDescription(row.description??"");setEditMode(row.priceMode??"fixed_gram");setEditAmount(decimalFromUnits(row));
 }
 async function manage(operation:OfficialManagementOperation){
  const row=selected;if(!row||locked||busy.current||!officialManagementOperations(row).includes(operation))return;
  const confirmation=operation==="publish"?"确认挂牌该草稿？":operation==="delist"?"确认下架？将保留商品与历史库存记录。":
   operation==="renew"?"确认续期？需要独立审核的新销售授权和最新确权；如已下架，续期不会自动复牌。":
   operation==="relist"?"确认重新挂牌？需另一项未消费的新授权、最新确权及库存与版本核验。":null;
  if(confirmation&&!window.confirm(confirmation))return;
  if((operation==="save"||operation==="reprice")&&!editAmount.trim()){setMessage("请输入售价。");return;}
  busy.current=true;setRunning(true);setMessage("");
  try{
   const token={assetKey:row.assetKey,expectedVersion:row.version},price={mode:editMode,amount:editAmount.trim()};
   await guarded({action:operation==="save"?"save_drafts":operation==="publish"?"publish_listing":operation,items:[token]},async()=>{
    const result=operation==="save"?await api.saveOfficialDrafts([{...token,kind:row.kind,metadata:{description:editDescription,price}}]):
     operation==="publish"?await api.publishOfficialDrafts([token]):
     operation==="reprice"?await api.changePublishedListing({...token,operation:"reprice",price}):
     await api.changePublishedListing({...token,operation});
    const [ack]=exactRows(result,[row.assetKey]);
    if(ack.version!==row.version+(operation==="publish"?2:1)||
      ack.state!==(operation==="save"?"draft":operation==="delist"||operation==="renew"&&row.state==="delisted"?"delisted":"listed")||
      (operation==="publish"&&!ack.productId)||
      (row.productId!==null&&ack.productId!==row.productId))throw Error("COMMIT_UNKNOWN_HOLD");
   });
   setSelected(null);setPage(null);setMessage(operation==="renew"&&row.state==="delisted"?"续期已确认，商品保持下架。请重新读取商品列表。":operation==="relist"?"重新挂牌已确认。请重新读取商品列表。":"操作已确认。请重新读取当前商品列表。");
  }catch(e){
   const code=e instanceof Error?e.message:"";
   if(code==="OWNERSHIP_OR_SALE_RIGHT_HOLD"&&(operation==="renew"||operation==="relist"||operation==="reprice"))
    setMessage("本次商品修改未提交：独立销售授权或最新确权未通过。请核对授权、证明及当前版本；不会自动重试。");
   else if(code==="UPLOAD_OR_INVENTORY_CONFLICT")setMessage("商品状态、库存、授权或版本核验未通过；请重新读取列表，不自动提交。");
   else if(code==="FORBIDDEN")setMessage("当前管理员会话未通过授权，未确认商品修改。");
   else if(Object.hasOwn(known,code))setMessage("本次操作未完成："+known[code]);
   else{setManageUnknown(row.assetKey);setMessage("操作结果未确认，已停止写入；请只读核对商品当前状态，不重复提交。");}
  }finally{busy.current=false;setRunning(false)}
 }
 return <div className="mx-auto max-w-3xl space-y-5 p-4">
  {readOnly?<p role="status" className="text-sm text-zinc-400">第一阶段：仅允许查看官方商品列表。商品写入尚未启用。</p>:<>
  <header><h1 className="text-xl font-semibold text-zinc-100">官方商品上传</h1><p className="mt-1 text-sm text-zinc-400">可保存草稿或直接挂牌，批量核验失败时整批回滚。礼物使用对应 NFT 官方动画，其他商品无需图片。</p></header>
  {rows.map((r,i)=><section key={r.id} className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
   <div className="flex items-center justify-between"><h2 className="text-sm font-medium text-zinc-300">商品 {i+1}</h2>{rows.length>1&&<button type="button" disabled={locked} onClick={()=>setRows(prev=>prev.filter(x=>x.id!==r.id))} className="text-sm text-zinc-400">移除</button>}</div>
   <label className="block space-y-1 text-sm text-zinc-300">商品类型<select className={field} value={r.kind} disabled={locked} onChange={e=>change(r.id,{kind:e.target.value as OfficialProductKind,identifier:""})}>{Object.entries(labels).map(([value,label])=><option key={value} value={value} disabled={value==="bot"}>{label}</option>)}</select></label>
   <label className="block space-y-1 text-sm text-zinc-300">商品标识<input className={field} value={r.identifier} disabled={locked} onChange={e=>change(r.id,{identifier:e.target.value})} placeholder={hints[r.kind]}/></label>
   <div className="grid gap-3 sm:grid-cols-2">
    <label className="block space-y-1 text-sm text-zinc-300">定价方式<select className={field} disabled={locked} value={r.mode} onChange={e=>change(r.id,{mode:e.target.value as Row["mode"]})}><option value="fixed_gram">固定 GRAM</option><option value="anchored_usdt">锚定 USDT</option></select></label>
    <label className="block space-y-1 text-sm text-zinc-300">售价（{r.mode==="fixed_gram"?"GRAM":"USDT"}）<input className={field} inputMode="decimal" value={r.amount} disabled={locked} onChange={e=>change(r.id,{amount:e.target.value})}/></label>
   </div>
   <label className="block space-y-1 text-sm text-zinc-300">商品描述<textarea className={field} maxLength={4000} rows={2} value={r.description} disabled={locked} onChange={e=>change(r.id,{description:e.target.value})}/></label>
  </section>)}
  <div className="flex flex-wrap items-center gap-3">
   {rows.length<50&&!hold&&<button type="button" className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200" disabled={running} onClick={()=>setRows(prev=>prev.length<50?[...prev,blank(++seq.current)]:prev)}>添加商品</button>}
   <button type="button" disabled={locked} className="rounded-lg bg-indigo-600 px-5 py-2.5 font-medium text-white disabled:opacity-50" onClick={()=>void submit()}>{running&&!hold?"正在核验并挂牌…":"上传并挂牌"}</button>
   <button type="button" disabled={locked} className="rounded-lg border border-indigo-400 px-4 py-2 text-indigo-200 disabled:opacity-50" onClick={()=>void submit(true)}>保存草稿</button>
   {hold&&<button type="button" disabled={running} className="rounded-lg border border-indigo-400 px-4 py-2 text-indigo-200" onClick={()=>void reconcile()}>查询本批状态</button>}
  </div>
  {result.length>0&&<ul className="space-y-2 text-sm text-zinc-300">{result.map(r=><li key={r.assetKey} className="flex flex-wrap justify-between gap-2 border-b border-zinc-800 pb-2"><span className="break-all">{r.product?.name??r.assetKey}</span><span>{r.state==="listed"?"已挂牌":r.state==="draft"?"草稿已保存":r.state==="unavailable"?"已记录，当前不可用":"未查到"}</span></li>)}</ul>}
  </>}
  {message&&<p role="status" className="rounded-lg bg-zinc-900 p-3 text-sm text-zinc-200">{message}</p>}
  <section className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950 p-4">
   <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">商品管理</h2><button type="button" disabled={running} className="rounded border border-zinc-600 px-3 py-2" onClick={()=>void loadList()}>读取商品列表</button></div>
   {manageUnknown&&<p role="alert" className="rounded bg-amber-950 p-2 text-amber-100 break-all">结果未确认，禁止继续写入：{manageUnknown}。可读取列表核对状态；不会自动重试。</p>}
   {page&&<><ul className="divide-y divide-zinc-800">{page.items.map(row=><li key={row.assetKey} className="flex flex-wrap items-center justify-between gap-2 py-3">
    <div className="min-w-0"><p className="text-zinc-100 break-all">{row.name??row.assetKey}</p><p className="text-sm text-zinc-400">{labels[row.kind]} · {states[row.state]} · {row.priceMode?decimalFromUnits(row)+(row.priceMode==="fixed_gram"?" GRAM":" USDT"):"未设置价格"}</p></div>
    {!readOnly&&officialManagementOperations(row).length>0&&<button type="button" disabled={locked} className="rounded border border-zinc-600 px-3 py-1.5" onClick={()=>select(row)}>管理</button>}
   </li>)}</ul>{page.items.length===0&&<p className="text-sm text-zinc-400">没有商品记录。</p>}
   {page.nextCursor&&<button type="button" disabled={running} className="rounded border border-zinc-600 px-3 py-1.5" onClick={()=>void loadList(page.nextCursor)}>下一页</button>}</>}
   {!readOnly&&selected&&<div className="space-y-3 border-t border-zinc-800 pt-3">
    <p className="break-all">{selected.name??selected.assetKey} · {states[selected.state]} · 版本 {selected.version}</p>
    {selected.state==="draft"&&<label className="block text-sm">描述<textarea className={field} disabled={locked} value={editDescription} maxLength={4000} onChange={e=>setEditDescription(e.target.value)}/></label>}
    {(officialManagementOperations(selected).includes("save")||officialManagementOperations(selected).includes("reprice"))&&<div className="grid gap-2 sm:grid-cols-2">
     <label className="text-sm">定价方式<select className={field} value={editMode} disabled={locked} onChange={e=>setEditMode(e.target.value as Row["mode"])}><option value="fixed_gram">固定 GRAM</option><option value="anchored_usdt">锚定 USDT</option></select></label>
     <label className="text-sm">售价<input className={field} inputMode="decimal" disabled={locked} value={editAmount} onChange={e=>setEditAmount(e.target.value)}/></label>
    </div>}
    <div className="flex flex-wrap gap-2">
     {officialManagementOperations(selected).includes("save")&&<><button type="button" disabled={locked} className="rounded border border-zinc-600 px-3 py-2" onClick={()=>void manage("save")}>保存修改</button><button type="button" disabled={locked} className="rounded bg-indigo-600 px-3 py-2 text-white" onClick={()=>void manage("publish")}>确认挂牌</button></>}
     {officialManagementOperations(selected).includes("reprice")&&<button type="button" disabled={locked} className="rounded bg-indigo-600 px-3 py-2 text-white" onClick={()=>void manage("reprice")}>确认改价</button>}
     {officialManagementOperations(selected).includes("delist")&&<button type="button" disabled={locked} className="rounded border border-rose-500 px-3 py-2 text-rose-300" onClick={()=>void manage("delist")}>下架</button>}
     {officialManagementOperations(selected).includes("renew")&&<button type="button" disabled={locked} className="rounded border border-indigo-400 px-3 py-2 text-indigo-200" onClick={()=>void manage("renew")}>续期销售授权</button>}
     {officialManagementOperations(selected).includes("relist")&&<button type="button" disabled={locked} className="rounded bg-indigo-600 px-3 py-2 text-white" onClick={()=>void manage("relist")}>重新挂牌</button>}
     <button type="button" disabled={running} className="rounded border border-zinc-600 px-3 py-2" onClick={()=>setSelected(null)}>关闭</button>
    </div>
   </div>}
   {!readOnly&&<p className="text-sm text-zinc-400">销售授权续期与重新挂牌需要独立审核的新授权和最新确权；续期不会自动恢复下架商品。未开放真实交易。</p>}
  </section>
 </div>;
}
