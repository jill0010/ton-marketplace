import {parseV4AdminRate} from "../../supabase/functions/_shared/v4-admin-chain-policy.ts";
import {useRef,useState} from "react";
import {Address,beginCell} from "@ton/core";
import {useTonConnectUI,useTonWallet} from "@tonconnect/ui-react";
import {supabase} from "../lib/supabase";
type ChainState={owner:string;marketplace:string;escrow:string;purchase:number;intake:number;fee:number;rateMicros:string;rateExpiresAt:number;rateObservedAt:number;oracle:string|null;observedAt:string};
type Custody={escrowId:string;status:number;productId:string;seller:string;nft:string;custodyVerified:boolean;returnEligible:boolean};
type Operation="purchase"|"intake"|"fee";
async function call(body:Record<string,unknown>){
 const {data,error}=await supabase.functions.invoke("marketplace-v2-state",{body});
 if(error){let message=error.message;try{const context=(error as {context?:Response}).context;if(context){const details=await context.clone().json();if(typeof details?.error==="string")message=details.error;}}catch{/* keep original */}throw Error(message);}
 if(data?.success!==true)throw Error(data?.error??"链上状态不可用");return data;
}
function same(a:string,b:string){try{return Address.parse(a).equals(Address.parse(b));}catch{return false;}}
const statusLabels:Record<number,string>={0:"待托管",1:"已托管",2:"交付中",3:"已交付",4:"退款中",5:"已退回",7:"待登记",8:"未登记退回中",9:"待退回"};
export function V4ChainAdminControls(){
 const [ui]=useTonConnectUI(),wallet=useTonWallet();
 const [state,setState]=useState<ChainState|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [operation,setOperation]=useState<Operation>("purchase"),[fee,setFee]=useState(""),[reason,setReason]=useState(""),[confirm,setConfirm]=useState(""),[otp,setOtp]=useState("");
 const [item,setItem]=useState(""),[record,setRecord]=useState<Custody|null>(null),[looked,setLooked]=useState(false),[quarantined,setQuarantined]=useState<string|null>(null);
 const [rate,setRate]=useState(""),[source,setSource]=useState(""),[rateConfirm,setRateConfirm]=useState(""),[rateOtp,setRateOtp]=useState("");
 const [uncertain,setUncertain]=useState(false);const lock=useRef(false);
 const ownerConnected=!!state&&wallet?.account.chain==="-239"&&same(wallet.account.address,state.owner);
 const oracleConnected=!!state?.oracle&&wallet?.account.chain==="-239"&&same(wallet.account.address,state.oracle);
 let rateValid=false;try{rateValid=parseV4AdminRate(rate)>0n;}catch{/* invalid rate */}
 const next=operation==="fee"&&/^\d{1,3}$/.test(fee)?Number(fee):operation==="fee"?NaN:state?1-state[operation]:NaN;
 const changeValid=!!state&&Number.isInteger(next)&&next!==state[operation]&&next>=0&&next<=(operation==="fee"?500:1);
 async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError("");setMessage("");try{await fn();}catch(e){setError(e instanceof Error?e.message:"操作未完成");}finally{lock.current=false;setBusy(false);}}
 async function refresh(){setState(null);const r=await call({action:"v4-admin-chain-state"});setState(r.state);}
 async function inspect(){setRecord(null);setQuarantined(null);setLooked(false);const r=await call({action:"v4-admin-custody",item:item.trim()});setRecord(r.record);setQuarantined(r.quarantinedSeller??null);setLooked(true);}
 async function publishRate(){
  if(!state?.oracle||!oracleConnected||uncertain||rateConfirm!=="RATE"||source.trim().length<5||!/^\d{6}$/.test(rateOtp))throw Error("请检查汇率发布条件");
  const micros=parseV4AdminRate(rate),oracle=state.oracle,dest=state.marketplace,observedAt=Math.floor(Date.now()/1000);
  const {data,error}=await supabase.auth.mfa.listFactors();if(error)throw error;
  if(!data.totp.length)throw Error("请先设置双因素验证");
  const verified=await supabase.auth.mfa.challengeAndVerify({factorId:data.totp[0].id,code:rateOtp});setRateOtp("");if(verified.error)throw verified.error;
  const r=await call({action:"v4-admin-rate-prepare",rate,source,observedAt,wallet:oracle,confirmation:rateConfirm,requestId:crypto.randomUUID()});
  const payload=beginCell().storeUint(0x71b00209,32).storeUint(micros,64).storeUint(observedAt,32).storeUint(observedAt+300,32).endCell().toBoc().toString("base64"),now=Math.floor(Date.now()/1000);
  if(r.network!=="-239"||r.mayBroadcast!==false||!same(r.oracle,oracle)||!same(r.destination,dest)||r.payload!==payload||r.rateMicros!==micros.toString()||r.observedAt!==observedAt||r.expiresAt!==observedAt+300||r.amount!=="50000000"||!Number.isSafeInteger(r.validUntil)||r.validUntil<=now||r.validUntil>observedAt+110||ui.wallet?.account.chain!=="-239"||!same(ui.wallet.account.address,oracle))throw Error("汇率发布请求不匹配");
  setRateConfirm("");setUncertain(true);
  try{await ui.sendTransaction({validUntil:r.validUntil,network:"-239",from:oracle,messages:[{address:dest,amount:"50000000",payload}]});setMessage("钱包已返回汇率发布请求，尚未确认生效；请核查链上状态，不要重复提交。");}
  catch{setError("钱包结果未确认，请核查交易记录。");}
 }
 async function recover(){
  if(!state||!record?.returnEligible||!ownerConnected||uncertain||confirm!=="CONFIRM"||reason.trim().length<5||!/^\d{6}$/.test(otp))throw Error("请检查退回条件");
  const owner=state.owner,dest=state.escrow;
  const {data,error}=await supabase.auth.mfa.listFactors();if(error)throw error;
  if(!data.totp.length)throw Error("请先设置双因素验证");
  const verified=await supabase.auth.mfa.challengeAndVerify({factorId:data.totp[0].id,code:otp});setOtp("");if(verified.error)throw verified.error;
  const r=await call({action:"v4-admin-custody-prepare",item:record.nft,escrowId:record.escrowId,seller:record.seller,wallet:owner,reason,confirmation:confirm,requestId:crypto.randomUUID()});
  const payload=beginCell().storeUint(0x71b00403,32).storeUint(BigInt(record.escrowId),64).endCell().toBoc().toString("base64"),now=Math.floor(Date.now()/1000);
  if(r.network!=="-239"||r.mayBroadcast!==false||!same(r.owner,owner)||!same(r.destination,dest)||!same(r.seller,record.seller)||r.escrowId!==record.escrowId||r.payload!==payload||r.amount!=="150000000"||!Number.isSafeInteger(r.validUntil)||r.validUntil<=now||r.validUntil>now+120||ui.wallet?.account.chain!=="-239"||!same(ui.wallet.account.address,owner))throw Error("退回请求不匹配");
  setConfirm("");setRecord(null);setLooked(false);setUncertain(true);
  try{await ui.sendTransaction({validUntil:r.validUntil,network:"-239",from:owner,messages:[{address:dest,amount:"150000000",payload}]});setMessage("钱包已返回请求结果；请核查 NFT 所有权和链上退回结果，不要重复提交。");}
  catch{setError("钱包结果未确认，请核查后处理，不要重复提交。");}
 }
 async function submit(){
  if(!state||!ownerConnected||!changeValid||confirm!=="CONFIRM"||reason.trim().length<5||!/^\d{6}$/.test(otp)||uncertain)throw Error("请检查操作条件");
  const previous=state[operation],owner=state.owner;
  const {data,error}=await supabase.auth.mfa.listFactors();if(error)throw error;
  if(!data.totp.length)throw Error("请先在应用层紧急控制中心设置双因素验证");
  const verified=await supabase.auth.mfa.challengeAndVerify({factorId:data.totp[0].id,code:otp});setOtp("");if(verified.error)throw verified.error;
  const r=await call({action:"v4-admin-chain-prepare",operation,expected:previous,next,wallet:owner,reason,confirmation:confirm,requestId:crypto.randomUUID()});
  const dest=operation==="intake"?state.escrow:state.marketplace;
  const opcode=operation==="purchase"?0x71b0020B:operation==="intake"?0x71b00407:0x71b00206,bits=operation==="fee"?16:1;
  const payload=beginCell().storeUint(opcode,32).storeUint(previous,bits).storeUint(next,bits).endCell().toBoc().toString("base64");
  const now=Math.floor(Date.now()/1000);
  if(r.network!=="-239"||r.mayBroadcast!==false||!same(r.owner,owner)||!same(r.destination,dest)||r.payload!==payload||r.amount!=="50000000"||!Number.isSafeInteger(r.validUntil)||r.validUntil<=now||r.validUntil>now+120||ui.wallet?.account.chain!=="-239"||!same(ui.wallet.account.address,owner))throw Error("钱包操作准备不匹配");
  setConfirm("");setState(null);setUncertain(true);
  try{
   await ui.sendTransaction({validUntil:r.validUntil,network:"-239",from:owner,messages:[{address:dest,amount:"50000000",payload}]});
   setMessage("钱包已返回请求结果，尚未确认链上执行。请核查钱包交易及最新链上状态，不要重复提交。");
  }catch{setError("钱包结果未确认。请核查钱包交易记录；不要重复提交。");}
 }
 return <section className="space-y-4 rounded-2xl border border-white/10 p-5">
 <h2 className="text-lg font-semibold">V4 链上管理与手续费</h2>
 <p className="text-sm text-zinc-400">仅适用于最终绑定的 V4 主网合约。应用层暂停与链上暂停独立；此处每次操作必须由合约所有者钱包确认，不需要助记词。</p>
 <button className="rounded border px-3 py-2 text-sm" disabled={busy} onClick={()=>void run(refresh)}>读取最新链上状态</button>
 {error&&<p role="alert" className="text-red-300 text-sm">{error}</p>}{message&&<p className="text-amber-200 text-sm">{message}</p>}
 {state?<div className="grid gap-2 sm:grid-cols-2 text-sm"><p>购买：{state.purchase?"暂停":"未暂停"}</p><p>上架：{state.intake?"暂停":"未暂停"}</p><p>手续费：{(state.fee/100).toFixed(2)}%</p><p>USDT 汇率：{state.rateMicros==="0"||state.rateExpiresAt<=Date.now()/1000?"无有效报价":(Number(state.rateMicros)/1000000).toFixed(6)+" USDT/TON"}</p><p className="sm:col-span-2 text-zinc-400 break-all">所有者：{state.owner} · 观察时间 {new Date(state.observedAt).toLocaleString()}（非最终性证明）</p></div>:<p className="text-sm text-zinc-400">尚未取得已核验的 V4 主网状态；禁止发起操作。</p>}
 {state&&<div className="space-y-3">
 <button disabled={busy} className="rounded border px-3 py-2 text-sm" onClick={()=>void run(async()=>{await ui.openModal();})}>{ownerConnected?"所有者钱包已连接":"连接合约所有者钱包"}</button>
 <label className="block text-sm">操作<select className="mt-1 w-full rounded bg-zinc-900 p-2" value={operation} onChange={e=>{setOperation(e.target.value as Operation);setConfirm("");}}><option value="purchase">{state.purchase?"恢复链上购买":"暂停链上购买"}</option><option value="intake">{state.intake?"恢复链上上架":"暂停链上上架"}</option><option value="fee">修改手续费</option></select></label>
 {operation==="fee"&&<label className="block text-sm">新费率（基点，100 = 1%，范围 0–500）<input value={fee} onChange={e=>{setFee(e.target.value);setConfirm("");}} className="mt-1 w-full rounded bg-zinc-900 p-2" inputMode="numeric" maxLength={3}/>{Number.isFinite(next)&&<span>即 {(next/100).toFixed(2)}%</span>}</label>}
 <label className="block text-sm">原因<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={500} className="mt-1 w-full rounded bg-zinc-900 p-2"/></label>
 <label className="block text-sm">身份验证器六位验证码<input value={otp} onChange={e=>setOtp(e.target.value)} inputMode="numeric" maxLength={6} className="mt-1 w-full rounded bg-zinc-900 p-2"/></label>
 <label className="block text-sm">输入 CONFIRM 确认；钱包附带 0.05 TON（不是手续费费率）<input value={confirm} onChange={e=>setConfirm(e.target.value)} className="mt-1 w-full rounded bg-zinc-900 p-2"/></label>
 <button disabled={busy||uncertain||!ownerConnected||!changeValid||confirm!=="CONFIRM"||reason.trim().length<5||!/^\d{6}$/.test(otp)} onClick={()=>void run(submit)} className="rounded bg-amber-500 px-4 py-2 text-black disabled:opacity-40">在钱包确认链上操作</button>
 </div>}
 <div className="border-t border-white/10 pt-4 space-y-2"><h3 className="font-semibold">USDT 锚定汇率发布（人工应急）</h3>
 <p className="text-sm text-zinc-400">仅发布管理员在此刻核对的外部市场报价，有效期最多 5 分钟。不会自动获取市场报价或变更 Oracle 钱包。输入错误会影响所有锚定商品，请先核对来源。</p>
 <p className="text-sm break-all">合约指定 Oracle：{state?.oracle??"未配置或未核验"}</p>
 {state?.oracle&&<><button disabled={busy} className="rounded border px-3 py-2 text-sm" onClick={()=>void run(async()=>{await ui.openModal();})}>{oracleConnected?"Oracle 钱包已连接":"连接 Oracle 钱包"}</button>
 <label className="block text-sm">当前核对的 USDT / TON 汇率<input value={rate} onChange={e=>{setRate(e.target.value);setRateConfirm("");}} inputMode="decimal" maxLength={12} className="mt-1 w-full rounded bg-zinc-900 p-2"/></label>
 <label className="block text-sm">报价来源与核对说明<input value={source} onChange={e=>setSource(e.target.value)} maxLength={500} className="mt-1 w-full rounded bg-zinc-900 p-2"/></label>
 <label className="block text-sm">六位身份验证器验证码<input value={rateOtp} onChange={e=>setRateOtp(e.target.value)} inputMode="numeric" maxLength={6} className="mt-1 w-full rounded bg-zinc-900 p-2"/></label>
 <label className="block text-sm">确认刚刚核对过市场汇率后输入 RATE（钱包附带 0.05 TON）<input value={rateConfirm} onChange={e=>setRateConfirm(e.target.value)} className="mt-1 w-full rounded bg-zinc-900 p-2"/></label>
 <button disabled={busy||uncertain||!oracleConnected||!rateValid||source.trim().length<5||rateConfirm!=="RATE"||!/^\d{6}$/.test(rateOtp)} onClick={()=>void run(publishRate)} className="rounded border px-3 py-2 text-sm disabled:opacity-40">在 Oracle 钱包确认汇率发布</button></>}
 </div>
 {uncertain&&<p className="text-sm text-amber-200">本页面已发起过钱包请求。请先核查交易及状态；本次页面会话不再允许提交其他链上操作。</p>}
 <div className="border-t border-white/10 pt-4 space-y-2"><h3 className="font-semibold">异常 NFT 托管查询</h3><p className="text-sm text-zinc-400">查询活动托管及未登记隔离记录。仅对状态为待退回、没有商品和订单绑定且已核验托管的 NFT 准备退回；接收人由合约记录决定。</p>
 <input aria-label="NFT 地址" placeholder="NFT 合约地址" className="w-full rounded bg-zinc-900 p-2 text-sm" value={item} onChange={e=>{setItem(e.target.value);setRecord(null);setQuarantined(null);setLooked(false);setConfirm("");}}/>
 <button className="rounded border px-3 py-2 text-sm" disabled={busy||!item.trim()} onClick={()=>void run(inspect)}>查询托管记录</button>
 {looked&&(record?<div className="break-all text-sm"><p>托管编号：{record.escrowId} · 商品编号：{record.productId}</p><p>状态：{statusLabels[record.status]??"未知状态"}</p><p>原所有者：{record.seller}</p><p>当前托管所有权：{record.custodyVerified?"已观察到托管持有":"未确认（不代表已退回）"}</p>{record.returnEligible?<div className="mt-3 space-y-2"><p className="text-amber-200">符合未登记 NFT 退回准备条件。只退至上方原所有者；使用上方链上管理区的操作原因、验证码及 CONFIRM，钱包附带 0.15 TON。</p><button disabled={busy||uncertain||!ownerConnected||confirm!=="CONFIRM"||reason.trim().length<5||!/^\d{6}$/.test(otp)} onClick={()=>void run(recover)} className="rounded border px-3 py-2 disabled:opacity-40">在钱包确认退回 NFT</button></div>:<p>当前不允许此退回操作；保留原订单及托管状态。</p>}</div>:<p className="break-all text-sm">{quarantined?"未登记隔离通知记录的申报原所有者："+quarantined+"（尚未认证 NFT 身份，仅供人工复核；须原所有者按合约恢复）":"未查询到活动托管或隔离通知记录，不代表 NFT 已退回。"}</p>)}</div>
 </section>
}
