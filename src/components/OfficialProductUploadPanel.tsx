import {useRef,useState} from "react";
import {Address} from "@ton/core";
import type {OfficialProductApi,OfficialUploadItem,OfficialProductKind} from "../lib/w04OfficialProducts";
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
type Listing={assetKey:string;state:string;productId?:string|null;product?:{name?:string}|null};
function exactRows(rows:unknown[],keys:string[]):Listing[]{
 const result=rows as Listing[];
 if(result.length!==keys.length||new Set(result.map(r=>r?.assetKey)).size!==keys.length||result.some(r=>!r||!keys.includes(r.assetKey)))throw Error("COMMIT_UNKNOWN_HOLD");
 return result;
}
// UI-only values, never persisted drafts. Backend is the only authorization,
// ownership, price unit, concurrency and atomicity authority.
export function OfficialProductUploadPanel({api}:{api:OfficialProductApi}){
 const {uploadOfficialProducts,readOfficialListings,resolveOfficialProductIdentifiers}=api;
 const [rows,setRows]=useState<Row[]>([blank(1)]),seq=useRef(1);
 const busy=useRef(false),[running,setRunning]=useState(false),[message,setMessage]=useState(""),[result,setResult]=useState<Listing[]>([]);
 const [hold,setHold]=useState<string[]|null>(null);
 const locked=running||hold!==null;
 const change=(id:number,next:Partial<Row>)=>setRows(prev=>prev.map(r=>r.id===id?{...r,...next}:r));
 async function submit(){
  if(busy.current||hold)return;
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
   const ack=exactRows(await uploadOfficialProducts(items),keys);
   if(ack.some(r=>r.state!=="listed"||!r.productId))throw Error("COMMIT_UNKNOWN_HOLD");
   setResult(ack);setRows([blank(++seq.current)]);setMessage(`已原子挂牌 ${ack.length} 件商品。`);
  }catch(e){
   const code=e instanceof Error?e.message:"";
   if(Object.hasOwn(known,code))setMessage(known[code]);
   else if(!mutationStarted)setMessage("暂时无法定位商品，未提交任何挂牌操作。请核对标识或稍后再试。");
   else{setHold(keys);setMessage("提交结果未确认。已暂停再次提交，请查询这批商品的精确状态。");}
  }finally{busy.current=false;setRunning(false);}
 }
 async function reconcile(){
  if(!hold||busy.current)return;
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
 return <div className="mx-auto max-w-3xl space-y-5 p-4">
  <header><h1 className="text-xl font-semibold text-zinc-100">官方商品上传</h1><p className="mt-1 text-sm text-zinc-400">上传即挂牌，批量核验失败时整批回滚。礼物自动使用对应 NFT 官方动画，其他商品无需图片。</p></header>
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
   {hold&&<button type="button" disabled={running} className="rounded-lg border border-indigo-400 px-4 py-2 text-indigo-200" onClick={()=>void reconcile()}>查询本批状态</button>}
  </div>
  {message&&<p role="status" className="rounded-lg bg-zinc-900 p-3 text-sm text-zinc-200">{message}</p>}
  {result.length>0&&<ul className="space-y-2 text-sm text-zinc-300">{result.map(r=><li key={r.assetKey} className="flex flex-wrap justify-between gap-2 border-b border-zinc-800 pb-2"><span className="break-all">{r.product?.name??r.assetKey}</span><span>{r.state==="listed"?"已挂牌":r.state==="unavailable"?"已记录，当前不可用":"未查到"}</span></li>)}</ul>}
 </div>;
}
