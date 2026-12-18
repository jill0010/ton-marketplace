import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
import {useLanguage} from "../lib/useLanguage";
import {callObservedTelegram,readExistingTelegramIdentity,telegramIdentityChanged,r6SessionBinding,sameR6SessionBinding,type PurchaseIntent} from "../lib/telegram-login";
import {tonAmount,type ChannelListing} from "../lib/offchain-market";
import {parseAttemptRecovery,type RecoveryRow} from "../lib/offchain-attempt-recovery";
import {anonymousSupabase} from "../lib/supabase";
import type {R5WalletState} from "../lib/offchain-device-session";

// DEV-only; a recovered response is never authorization to send.
function RecoveryPanel({chat}:{chat:string}){
 const {t}=useLanguage();
 const [walletState,setWalletState]=useState<R5WalletState>("disconnected"),[walletLink,setWalletLink]=useState("");
 const [connecting,setConnecting]=useState(false);
 const isolated=useRef<{connect:()=>string;state:()=>R5WalletState;close:()=>void}|null>(null),walletGeneration=useRef(0),busyWallet=useRef(false);
 function closeWallet(){++walletGeneration.current;isolated.current?.close();isolated.current=null;busyWallet.current=false;setConnecting(false);setWalletLink("");setWalletState("disconnected")}
 useEffect(()=>{
  const clear=()=>closeWallet();window.addEventListener(telegramIdentityChanged,clear);
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"||event==="SIGNED_IN"||event==="USER_UPDATED")clear()});
  return()=>{++walletGeneration.current;isolated.current?.close();isolated.current=null;busyWallet.current=false;subscription.unsubscribe();window.removeEventListener(telegramIdentityChanged,clear)};
 },[]);
 async function binding(){
  const before=(await anonymousSupabase.auth.getSession()).data.session,identity=await readExistingTelegramIdentity();
  const after=(await anonymousSupabase.auth.getSession()).data.session;
  const a=r6SessionBinding(before,identity),b=r6SessionBinding(after,identity);
  if(!identity||!a||a!==b)throw Error("Identity changed");return {key:a,identity};
 }
 async function connectWallet(){
  if(busyWallet.current)return;
  closeWallet();const seq=walletGeneration.current;busyWallet.current=true;setConnecting(true);setWalletState("connecting");
  const deadline=Math.floor(Date.now()/1000)+110;
  try{
   const session=await binding();if(seq!==walletGeneration.current)return;
   const challenge=await callObservedTelegram({action:"issue-offchain-test-wallet-proof"},session.identity,()=>seq===walletGeneration.current) as unknown as Record<string,unknown>;
   if(challenge.success!==true||challenge.available!==true||challenge.payment_enabled!==false||challenge.may_broadcast!==false||challenge.fixture_only!==true||typeof challenge.payload!=="string")throw Error("Proof unavailable");
   const mod=await import("../lib/offchain-isolated-wallet");
   if(seq!==walletGeneration.current)return;
   if((await binding()).key!==session.key||seq!==walletGeneration.current)throw Error("Identity changed");
   isolated.current=mod.createIsolatedWalletConnection(challenge.payload,async body=>{
    if(seq!==walletGeneration.current||(await binding()).key!==session.key||seq!==walletGeneration.current)return false;
    const r=await callObservedTelegram(body,session.identity,()=>seq===walletGeneration.current) as unknown as Record<string,unknown>;
    return seq===walletGeneration.current&&(await binding()).key===session.key&&seq===walletGeneration.current&&r.success===true&&r.verified===true&&r.address===body.address&&r.network==="-3"&&r.payment_enabled===false&&r.may_broadcast===false&&r.fixture_only===true;
   },state=>{if(seq===walletGeneration.current){setWalletState(state);if(state!=="connecting")setWalletLink("")}},deadline);
   const link=isolated.current.connect();
   if(seq===walletGeneration.current&&isolated.current.state()==="connecting")setWalletLink(link);
  }catch{if(seq===walletGeneration.current){closeWallet();setWalletState("failed")}}
  finally{if(seq===walletGeneration.current){busyWallet.current=false;setConnecting(false)}}
 }
 const [rows,setRows]=useState<RecoveryRow[]|null>(null),[more,setMore]=useState(false),[failed,setFailed]=useState(false),[revision,setRevision]=useState(0);
 useEffect(()=>{
  let seq=0,alive=true;
  const load=async()=>{
   const n=++seq;setRows(null);setMore(false);setFailed(false);
   try{
    const before=(await anonymousSupabase.auth.getSession()).data.session;
    const identity=await readExistingTelegramIdentity();
    if(!before||!identity)throw Error("Login required");
    const r=await callObservedTelegram({action:"recover-offchain-payment-attempts",chat_id:chat},identity,()=>alive&&n===seq);
    const current=await readExistingTelegramIdentity();
    const after=(await anonymousSupabase.auth.getSession()).data.session;
    if(!sameR6SessionBinding(before,identity,after,current))throw Error("Identity changed");
    const parsed=parseAttemptRecovery(r,chat);
    if(alive&&n===seq){setRows(parsed.rows);setMore(parsed.more)}
   }catch{if(alive&&n===seq)setFailed(true)}
  };
  void load();window.addEventListener(telegramIdentityChanged,load);
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange((event)=>{if(event==="SIGNED_OUT"||event==="SIGNED_IN"){++seq;setRows(null);setMore(false);setFailed(true)}});
  return()=>{alive=false;++seq;window.removeEventListener(telegramIdentityChanged,load);subscription.unsubscribe()};
 },[chat,revision]);
 return <section className="space-y-2 rounded-lg border border-white/10 p-3 text-xs">
  <p>{t("Payment recovery (development only)","付款恢复（仅开发环境）")}</p>
  <p role="status">{walletState==="testnet_connected"?t("Test network wallet verified. Payment disabled.","测试网钱包身份已核验，付款已关闭。"):walletState==="connecting"?t("Waiting for test wallet connection.","等待测试网钱包连接。"):walletState==="verifying"?t("Verifying test wallet identity.","正在核验测试网钱包身份。"):walletState==="expired"?t("Connection expired. Start a new connection.","连接已过期，请重新连接。"):walletState==="failed"?t("Test wallet verification failed. Start a new connection.","测试网钱包核验失败，请重新连接。"):t("No test network wallet. Payment disabled.","未连接测试网钱包，付款已关闭。")}</p>
  <div className="flex flex-wrap gap-2">
   <button className="min-h-10 rounded-lg border border-white/20 px-3" onClick={()=>void connectWallet()} disabled={connecting||walletState==="connecting"||walletState==="verifying"||walletState==="testnet_connected"}>{t("Connect test network wallet","连接测试网钱包")}</button>
   <button className="min-h-10 rounded-lg border border-white/20 px-3" onClick={closeWallet}>{t("Close","关闭")}</button>
   {walletLink&&<><a className="min-h-10 rounded-lg border border-white/20 px-3 py-2" href={walletLink} target="_blank" rel="noopener noreferrer">{t("Open test network wallet","打开测试网钱包")}</a><p>{t("Desktop: copy the link locally for the offline QR helper. Do not share the link.","桌面端：复制链接到本地离线二维码工具，请勿分享链接。")}</p></>}
  </div>
  <button className="min-h-10 rounded-lg border border-white/20 px-3" onClick={()=>setRevision(x=>x+1)}>{t("Refresh","刷新")}</button>
  {failed?<p role="alert">{t("Purchase preview unavailable. Verify your account and retry.","购买准备暂不可用，请核验账号后重试。")}</p>:rows===null?<p role="status">{t("Loading...","加载中...")}</p>:<div role="status">
   {rows.length===0?<p>{t("No payment attempts found.","未找到付款尝试。")}</p>:rows.map(x=><p key={x.attempt_id}>{x.state==="wallet_response"?t("Wallet response recorded. Payment unconfirmed.","钱包响应已记录，付款未确认。"):x.state==="wallet_rejected"?t("Wallet rejected. Do not retry automatically.","钱包已拒绝，请勿自动重试。"):t("Payment outcome unknown. Do not pay again.","付款结果未知，请勿再次付款。")}</p>)}
   {more&&<p>{t("More payment attempts exist. Do not pay again.","还有更多付款尝试，请勿再次付款。")}</p>}
  </div>}
 </section>
}
const button="min-h-11 rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold disabled:opacity-50";
const small="min-h-10 rounded-lg border border-white/20 px-3 py-2 text-sm disabled:opacity-50";
const input="w-full min-h-11 rounded-lg border border-white/20 bg-black/20 px-3 py-2 text-sm";
export function OffchainPurchaseIntent({listing}:{listing:ChannelListing}){
 const {t}=useLanguage(),wallet=useVerifiedTonWallet(),[ton]=useTonConnectUI();
 const address=wallet.isWalletVerified?wallet.walletVerification?.address??"":"";
 const [recipient,setRecipient]=useState(""),[intent,setIntent]=useState<PurchaseIntent|null>(null),[code,setCode]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[now,setNow]=useState(()=>Date.now());
 const generation=useRef(0),flight=useRef(false),request=useRef<{key:string;id:string}|null>(null),intentScope=useRef<string|null>(null);
 useEffect(()=>{
  const clear=()=>{++generation.current;flight.current=false;request.current=null;intentScope.current=null;setBusy(false);setIntent(null);setRecipient("");setCode("");setMessage("")};
  clear();window.addEventListener(telegramIdentityChanged,clear);
  const {data:{subscription}}=anonymousSupabase.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"||event==="SIGNED_IN"||event==="USER_UPDATED")clear()});
  return()=>{++generation.current;intentScope.current=null;subscription.unsubscribe();window.removeEventListener(telegramIdentityChanged,clear)};
 },[address,listing.chat_id,listing.price_nano]);
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),1000);return()=>window.clearInterval(timer)},[]);
 const expired=!!intent&&Date.parse(intent.expires_at)<=now;
 const active=!!intent&&!expired&&["prepared","recipient_pending"].includes(intent.status);
 useEffect(()=>{if(!active)setCode("")},[active]);
 const name=recipient.trim().replace(/^@/,"").toLowerCase();
 async function run(action:"prepare"|"read"|"issue"|"inspect"){
  if(flight.current||!address)return;
  if(action!=="prepare"&&(!intent||!active))return;
  if(action==="inspect"&&(!import.meta.env.DEV||!intent?.purchase_epoch||intent.status!=="prepared"||!intent.recipient_verified||ton.wallet?.account.chain!=="-239"||ton.wallet?.account.address!==address))return;
  if(action==="prepare"&&!/^[a-z0-9_]{1,32}$/.test(name))return;
  const seq=++generation.current;flight.current=true;setBusy(true);setMessage("");
  if(action==="issue")setCode("");
  try{
   const before=(await anonymousSupabase.auth.getSession()).data.session;
   const identity=await readExistingTelegramIdentity();
   if(seq!==generation.current)return;
   if(!identity){setMessage("login");return}
   const scope=r6SessionBinding(before,identity);
   if(!scope||action!=="prepare"&&intentScope.current!==scope)throw Error("Identity changed");
   let body:Record<string,unknown>;
   if(action==="prepare"){
    const key=JSON.stringify([scope,listing.chat_id,listing.price_nano,address,name]);
    if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()};
    body={action:"prepare-offchain-intent",chat_id:listing.chat_id,price_nano:listing.price_nano,wallet:address,recipient:name,request_id:request.current.id};
   }else if(action==="inspect")body={action:"inspect-offchain-payment-eligibility",intent_id:intent!.id,purchase_epoch:intent!.purchase_epoch,price_nano:intent!.price_nano};
   else body={action:action==="read"?"read-offchain-intent":"issue-offchain-intent-code",intent_id:intent!.id};
   const r=await callObservedTelegram(body,identity,()=>seq===generation.current);
   const current=await readExistingTelegramIdentity(),after=(await anonymousSupabase.auth.getSession()).data.session;
   if(seq!==generation.current)return;
   if(!sameR6SessionBinding(before,identity,after,current))throw Error("Identity changed");
   if(r.payment_enabled!==false||r.may_broadcast!==false)throw Error("Unexpected payable response");
   if(action==="inspect"){
    if(ton.wallet?.account.chain!=="-239"||ton.wallet?.account.address!==address||r.status!=="review_passed_nonpayable"||r.intent_id!==intent!.id||r.may_sign!==false||typeof r.review_id!=="string"||!/^[0-9a-f-]{36}$/.test(r.review_id)||typeof r.expires_at!=="string"||!(Date.parse(r.expires_at)>Date.now()))throw Error("Invalid nonpayable review");
    setMessage("review");return;
   }
   if(action==="issue"){
    if(typeof r.recipient_code!=="string"||!/^[0-9a-f]{64}$/.test(r.recipient_code))throw Error("Invalid code");
    setCode(r.recipient_code);return;
   }
   const i=r.intent;
   if(!i||i.payment_enabled!==false||i.may_broadcast!==false||i.chat_id!==listing.chat_id||i.price_nano!==listing.price_nano||i.recipient_username!==name||!Number.isFinite(Date.parse(i.expires_at)))throw Error("Invalid preview");
   intentScope.current=scope;setIntent(i);setNow(Date.now());if(i.status!=="recipient_pending")setCode("");
  }catch{if(seq===generation.current){setCode("");setMessage("failed")}}
  finally{if(seq===generation.current){flight.current=false;setBusy(false)}}
 }
 function reset(){++generation.current;flight.current=false;request.current=null;intentScope.current=null;setBusy(false);setIntent(null);setCode("");setMessage("")}
 return <div className="space-y-2">
  <p className="text-xs text-zinc-400">{t("Purchase preview pilot","购买准备内测")}</p>
  <p className="text-xs text-zinc-400">{t("Preparing a purchase does not reserve the asset.","准备购买不会占用商品。")}</p>
  {!intent?<><label className="block text-sm" htmlFor="purchase-recipient">{t("Recipient Telegram username","接收者 Telegram 用户名")}</label><input id="purchase-recipient" className={input} dir="ltr" autoComplete="off" maxLength={33} value={recipient} disabled={busy} onChange={e=>{setRecipient(e.target.value);request.current=null}} placeholder="@username"/>
  <button className={button+" w-full"} disabled={busy||!address||!/^[a-z0-9_]{1,32}$/.test(name)} onClick={()=>void run("prepare")}>{t("Prepare purchase","准备购买")}</button></>:<div className="space-y-2 rounded-lg border border-white/10 p-3 text-sm">
   <p>{t("Sale price","出售价格")}: <span dir="ltr">{tonAmount(intent.price_nano)} GRAM</span></p>
   <p>{t("Processing reserve","交易预留金")}: <span dir="ltr">{tonAmount(intent.reserve_nano)} GRAM</span></p>
   <p>{t("Recipient","接收者")}: <span dir="ltr">@{intent.recipient_username}</span></p>
   <p>{t("Expires","到期")}: {new Date(intent.expires_at).toLocaleString()}</p>
   <p role="status">{expired||!active?t("Preview expired or changed. Request a new preview.","预览已过期或变更，请重新申请。"):intent.recipient_verified?t("Recipient confirmed","接收者已确认"):t("Recipient verification required before payment.","付款前需要核验接收者身份。")}</p>
   {active&&intent.status==="recipient_pending"&&<><button className={small} disabled={busy} onClick={()=>void run("issue")}>{t("Generate recipient code","生成接收确认码")}</button>{code&&<><input aria-label={t("Recipient confirmation code","接收确认码")} type="text" readOnly className={input} dir="ltr" value={code} autoComplete="off" onFocus={e=>e.currentTarget.select()}/><button className={small} onClick={()=>void navigator.clipboard.writeText(code).catch(()=>setMessage("copy"))}>{t("Copy code","复制确认码")}</button><p className="text-xs text-zinc-400">{t("Share the code privately with the intended recipient.","请私下将确认码分享给指定接收者。")}</p></>}</>}
   {import.meta.env.DEV&&active&&intent.status==="prepared"&&intent.recipient_verified&&intent.purchase_epoch&&<button className={small} disabled={busy||!address} onClick={()=>void run("inspect")}>{t("Inspect payment eligibility (development only)","核验付款资格（仅开发环境）")}</button>}
   <div className="flex flex-wrap gap-2"><button className={small} disabled={busy||!active} onClick={()=>void run("read")}>{t("Refresh","刷新")}</button><button className={small} disabled={busy} onClick={reset}>{t("Close","关闭")}</button></div>
  </div>}
  {!address&&<p className="text-xs text-amber-200">{t("Verify your TON wallet and Telegram account using the header controls.","请通过顶部按钮核验 TON 钱包与 Telegram 账户。")}</p>}
  {message&&<p role="alert" className="text-xs text-amber-200">{message==="review"?t("Eligibility review passed. Payment remains disabled.","资格审查通过，付款仍未开放。"):message==="login"?t("Sign in with Telegram in the header first.","请先通过顶部按钮登录 Telegram。"):message==="copy"?t("Copy manually.","请手动复制。"):t("Purchase preview unavailable. Verify your account and retry.","购买准备暂不可用，请核验账号后重试。")}</p>}
  {import.meta.env.DEV&&<RecoveryPanel key={listing.chat_id+":"+address} chat={listing.chat_id}/>}
  <Link className="block text-xs text-sky-300" to="/channels/intent-recipient">{t("Confirm recipient code","确认接收码")}</Link>
 </div>
}
