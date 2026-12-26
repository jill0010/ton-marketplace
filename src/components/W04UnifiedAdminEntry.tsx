import {useEffect,useRef,useState} from "react";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {useAdminSession} from "./AdminSessionProvider";
import {OfficialProductUploadPanel} from "./OfficialProductUploadPanel";
import {supabase} from "../lib/supabase";
import {exclusiveAdminAuth} from "../lib/admin-auth-coordination.mjs";
import {adminNativeScope} from "../lib/admin-native-scope";
import {withAdminReadDeadline} from "../lib/admin-session-recovery";
import {nativeW04Admission,confirmW04NativeWallet,createW04UnifiedApi} from "../lib/w04-unified-admin";
import {w04UnifiedTarget} from "../../supabase/functions/_shared/w04-unified-target.mjs";
import {browserW04WriteHold,type W04WriteHold} from "../lib/w04-write-hold";
import type {OfficialProductApi} from "../lib/w04OfficialProducts";
async function readSession(){
 const r=await withAdminReadDeadline(()=>supabase.auth.getSession(),8000);
 if(r.error)throw r.error;
 return r.data.session;
}
// Reuses the shared AdminShell session. Never logs in/registers a second
// administrator, requests a password, enrolls MFA, or changes Auth policy.
export function W04UnifiedAdminEntry(){
 const session=useAdminSession(),a=session.admission,[ton]=useTonConnectUI();
 const target=w04UnifiedTarget({enabled:import.meta.env.VITE_W04_UNIFIED_ADMIN_ENABLED,projectRef:import.meta.env.VITE_W04_TARGET_PROJECT_REF,
  url:import.meta.env.VITE_SUPABASE_URL,origin:window.location.origin,expectedOrigin:import.meta.env.VITE_W04_ADMIN_ORIGIN,key:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY});
 const [access,setAccess]=useState<{api:OfficialProductApi;writeHold:W04WriteHold;live:()=>boolean;expires:number}|null>(null);
 const [,refreshHold]=useState(0),[receiptReview,setReceiptReview]=useState<{marker:string;rows:unknown[]}|null>(null);
 const changed=()=>{if(mounted.current)refreshHold(n=>n+1)};
 const [busy,setBusy]=useState(false),[error,setError]=useState(false),[review,setReview]=useState(false);
 const mounted=useRef(false),running=useRef(false),generation=useRef(0);
 useEffect(()=>{mounted.current=true;const onStorage=()=>{refreshHold(n=>n+1);setReceiptReview(null)};window.addEventListener("storage",onStorage);return()=>{mounted.current=false;++generation.current;window.removeEventListener("storage",onStorage)}},[]);
 useEffect(()=>{++generation.current;setAccess(null);setError(false);setReceiptReview(null)},[a?.actor,a?.address,a?.sessionKey,a?.sessionAal,a?.fast,a?.walletOnly]);
 useEffect(()=>{if(!access)return;const timer=window.setTimeout(()=>{setAccess(null);setReview(true);setReceiptReview(null)},Math.max(0,access.expires-Date.now()));return()=>window.clearTimeout(timer)},[access]);
 const eligible=session.view.formal==="allowed"&&session.view.actor===a?.actor&&nativeW04Admission(a);
 async function open(){
  if(!eligible||!a||!target||running.current)return;
  const id=++generation.current,here=()=>mounted.current&&generation.current===id;
  running.current=true;setBusy(true);setError(false);setAccess(null);setReceiptReview(null);
  try{
   const admitted=session.captureAdmission(a),account=ton.wallet?.account;
   if(!account||account.chain!=="-239"||account.address!==a.address||!account.walletStateInit)throw Error("FORBIDDEN");
   const address=account.address,stateInit=account.walletStateInit;
   const current=()=>here()&&admitted()&&ton.wallet?.account.chain==="-239"&&ton.wallet.account.address===address&&ton.wallet.account.walletStateInit===stateInit;
   const scope=adminNativeScope(await readSession(),Date.now());
   if(!scope||scope.actor!==a.actor||scope.key!==a.sessionKey||scope.aal!=="aal2"||!current())throw Error("FORBIDDEN");
   const deps={target,expected:scope,read:readSession,live:current,now:Date.now,fetcher:fetch};
   const expires=await exclusiveAdminAuth(current,()=>confirmW04NativeWallet({...deps,admission:a,address,stateInit,sign:text=>ton.signData({type:"text",text,network:"-239",from:address})}));
   const live=()=>current()&&Date.now()<expires;
   const api=createW04UnifiedApi({...deps,live,receiptExpires:expires});
   await api.checkAccess();
   // On a new admission always verify the current list before allowing writes.
   await api.listOfficialProducts(null);
   if(!live())throw Error("FORBIDDEN");
   const writeHold=await browserW04WriteHold(scope.key,live,changed);
   if(!live())throw Error("FORBIDDEN");
   setAccess({api,writeHold,live,expires});setReview(false);
  }catch{if(here())setError(true)}
  finally{running.current=false;if(mounted.current)setBusy(false)}
 }
 if(!target)return <p role="status">官方商品管理未启用或环境不匹配。已停止，不进入旧商品后台。</p>;
 const active=access&&eligible&&access.live();
 const pending=active&&access?access.writeHold.inspect():null;
 async function inspectPending(){
  if(!access||!access.live()||!pending?.marker||busy)return;
  setBusy(true);setReceiptReview(null);
  try{
   const marker=pending.marker,markerText=JSON.stringify(marker),keys=marker.items.map(x=>x.assetKey);
   if(JSON.stringify(access.writeHold.inspect().marker)!==markerText)throw Error("FORBIDDEN");
   const rows=await (marker.action==="save_drafts"?access.api.readOfficialDrafts(keys):access.api.readOfficialListings(keys));
   if(!access.live()||JSON.stringify(access.writeHold.inspect().marker)!==markerText)throw Error("FORBIDDEN");
   // Display only the exact key/state/version receipt. Never clear the latch
   // from a general list or an ambiguous read; independent reconciliation.
   const safe=rows.map(r=>{const x=r as {assetKey?:unknown,state?:unknown,version?:unknown};return {assetKey:x.assetKey,state:x.state,observedVersion:x.version,expectedVersion:marker.items.find(i=>i.assetKey===x.assetKey)?.expectedVersion}});
   if(safe.length!==keys.length||new Set(safe.map(x=>x.assetKey)).size!==keys.length||safe.some(x=>typeof x.assetKey!=="string"||!keys.includes(x.assetKey)||typeof x.state!=="string"||(x.observedVersion!==null&&!Number.isSafeInteger(x.observedVersion))))throw Error("FORBIDDEN");
   setReceiptReview({marker:markerText,rows:safe});
  }catch{setError(true)}finally{setBusy(false)}
 }
 return <section className="space-y-3">
  <h1 className="text-xl font-semibold">官方商品管理</h1>
  {!eligible?<p role="status">需要现有管理员的原生 AAL2 钱包快会话。请使用统一后台的正式身份验证；不启用旧 AAL1。</p>:
   !active?<button type="button" disabled={busy} className="rounded border border-zinc-600 px-3 py-2" onClick={()=>void open()}>{busy?"核验中…":"确认钱包并打开商品管理"}</button>:null}
  {review&&<p role="status">五分钟钱包回执已到期。若有未确认操作，请重新核对商品列表，不自动重试。</p>}
  {error&&<p role="alert">当前会话、权限或接口未通过核验。已停止，不进入旧后台。</p>}
  {active&&pending?.blocked&&<div role="alert" className="space-y-2 rounded border border-amber-700 p-3 text-amber-200">
   <p>存在未确认商品写入，已暂停全部写入；可只读核对，不会重试或自动解除。</p>
   {pending.marker&&<><p>原操作：{pending.marker.action}，{pending.marker.items.length} 项。</p><button type="button" disabled={busy} onClick={()=>void inspectPending()}>核对原操作精确记录</button></>}
   {receiptReview&&receiptReview.marker===JSON.stringify(pending.marker)&&<pre className="whitespace-pre-wrap break-all">{JSON.stringify(receiptReview.rows,null,2)}</pre>}
  </div>}
  {active&&access&&<OfficialProductUploadPanel api={access.api} writeHold={access.writeHold} blocked={pending?.blocked!==false}/>}
 </section>;
}
