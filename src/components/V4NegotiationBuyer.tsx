import {AuxiliaryIcon} from "./UsernameDetail"
import {useEffect,useRef,useState} from "react";
import {Address,beginCell} from "@ton/core";
import {useTonConnectUI} from "@tonconnect/ui-react";
import {anonymousSupabase,ensureAnonymousSession} from "../lib/supabase";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
import {getV4MainnetBinding} from "../../supabase/functions/_shared/marketplace-v4-release";
const same=(a:string,b:string)=>{try{return Address.parse(a).equals(Address.parse(b))}catch{return false}};
export function V4NegotiationBuyer({productId,listed,allowNewPayment=false,t}:{productId:string;listed:boolean;allowNewPayment?:boolean;t:(en:string,zh:string)=>string}){
 const [ui]=useTonConnectUI();const {walletAddress,isWalletVerified,connectAndVerifyWallet}=useVerifiedTonWallet();
 const [available,setAvailable]=useState(false),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[state,setState]=useState("none"),[contact,setContact]=useState(""),[message,setMessage]=useState("");
 const lock=useRef(false);
 async function call(action:string,extra:Record<string,unknown>={}){
  await ensureAnonymousSession();
  const {data,error}=await anonymousSupabase.functions.invoke("v4-negotiation",{body:{action,product_id:productId,...extra}});
  if(error||data?.success!==true)throw Error(t("Negotiation request unavailable. Do not pay again if you have already confirmed a payment.","商议服务暂不可用，若已确认支付请勿重复付款。"));
  return data;
 }
 useEffect(()=>{let alive=true;setAvailable(false);setOpen(false);setState("none");setContact("");setMessage("");
  void call("availability").then(r=>{if(alive)setAvailable(listed&&r.available===true)}).catch(()=>{});
  if(isWalletVerified&&walletAddress)void call("buyer-status").then(r=>{if(alive){setState(r.state);if(r.state==="paid"&&typeof r.contact==="string")setContact(r.contact)}}).catch(()=>{});
  return()=>{alive=false};
 },[productId,listed,walletAddress,isWalletVerified]);
 useEffect(()=>{
  if(!isWalletVerified||!walletAddress||state!=="pending")return;
  let alive=true;
  const timer=setInterval(()=>{if(lock.current)return;void call("buyer-status").then(r=>{if(alive&&r.state==="paid"&&typeof r.contact==="string"&&/^[a-z][a-z0-9_]{3,30}[a-z0-9]$/i.test(r.contact)){setContact(r.contact);setState("paid");setMessage("");}}).catch(()=>{});},15000);
  return()=>{alive=false;clearInterval(timer)};
 },[productId,walletAddress,isWalletVerified,state]);
 async function run(pay:boolean){
  if(pay&&!allowNewPayment)return;
  if(lock.current)return;lock.current=true;setBusy(true);setMessage("");
  try{
   if(!isWalletVerified||!walletAddress){await connectAndVerifyWallet(true);return;}
   const before=ui.wallet?.account.address;
   if(!before||ui.wallet?.account.chain!=="-239"||!same(before,walletAddress))throw Error("Mainnet wallet required");
   const r=await call(pay?"buyer-prepare":"buyer-status",pay?{confirm:true}:{});
   if(!ui.wallet||!same(ui.wallet.account.address,before)||ui.wallet.account.chain!=="-239")throw Error("Wallet changed");
   setState(r.state);
   if(r.state==="paid"){if(typeof r.contact!=="string"||!/^[a-z][a-z0-9_]{3,30}[a-z0-9]$/i.test(r.contact))throw Error("Contact unavailable");setContact(r.contact);return;}
   if(r.state!=="prepared")return;
   const binding=getV4MainnetBinding(),now=Math.floor(Date.now()/1000);
   if(!pay||!binding||r.network!=="-239"||!same(r.buyer,before)||!same(r.treasury,binding.treasury)||r.amount_nano!=="1000000000"||!/^[0-9a-f-]{36}$/.test(r.payment_ref)||!Number.isSafeInteger(r.valid_until)||r.valid_until<=now||r.valid_until>now+300)throw Error("Payment intent mismatch");
   const payload=beginCell().storeUint(0,32).storeStringTail("v4-negotiation:"+r.payment_ref).endCell().toBoc().toString("base64");
   if(payload!==r.payload)throw Error("Payment payload mismatch");
   setState("pending");
   try{await ui.sendTransaction({network:"-239",from:Address.parse(before).toRawString(),validUntil:r.valid_until,messages:[{address:Address.parse(r.treasury).toString({bounceable:true,testOnly:false}),amount:"1000000000",payload}]});}
   finally{setMessage(t("Check payment status after wallet confirmation. Do not pay again.","钱包确认后请查询到账状态，不要重复支付。"));}
  }catch(e){setMessage(e instanceof Error?e.message:"Unavailable");}finally{setBusy(false);lock.current=false;}
 }
 if(allowNewPayment&&!available&&state==="none")return null;
 return <><button type="button" className="ud-link" onClick={()=>setOpen(true)}><AuxiliaryIcon name="contact"/>{!allowNewPayment&&state==="none"?t("Check payment","查询付款"):t("Negotiate price","商议价格")}</button>
 {open&&<div role="dialog" aria-modal="true" aria-label={!allowNewPayment&&state==="none"?t("Check payment","查询付款"):t("Negotiate price","商议价格")} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"><section className="w-full max-w-sm space-y-4 rounded-2xl bg-[#202930] p-5 text-white">
 <h2 className="text-lg font-bold">{!allowNewPayment&&state==="none"?t("Check payment","查询付款"):t("Negotiate price","商议价格")}</h2>
 {state==="paid"&&contact?<><p className="break-all text-xl">@{contact}</p><a href={"https://t.me/"+contact} target="_blank" rel="noreferrer" className="block rounded bg-sky-600 p-3 text-center">{t("Contact seller","联系卖家")}</a><p className="text-xs text-zinc-300">{t("Keep NFT payments on the marketplace.","请通过商城完成 NFT 交易。")}</p></>:<>
 {allowNewPayment&&<><p className="text-xl font-bold">1 TON</p><p className="text-sm text-zinc-300">{t("Unlock the seller’s consented Telegram contact. This is a platform fee, not a purchase, and does not guarantee a reply or discount. Contact is the version consented to when the order was prepared.","解锁卖家授权的 Telegram 联系方式。费用归平台，不是购买款，不保证回复或降价。联系方式以订单创建时的授权版本为准。")}</p></>}
 {state==="none"&&available&&allowNewPayment?<button disabled={busy} className="w-full rounded bg-sky-600 p-3 disabled:opacity-50" onClick={()=>void run(true)}>{isWalletVerified?t("Pay 1 TON","支付 1 TON"):t("Verify wallet","验证钱包")}</button>:<p className="text-sm text-amber-200">{state==="none"?t("New negotiation payments are unavailable. Check existing payments only.","新商议付款暂未开放，仅可查询已有付款。"):t("Existing order awaiting verification or review. Do not pay again.","已有订单等待核验或人工处理，请勿重复付款。")}</p>}
 <button disabled={busy} className="w-full rounded border p-3" onClick={()=>void run(false)}>{t("Check payment","查询付款")}</button></>}
 {message&&<p role="status" className="text-xs text-zinc-300">{message}</p>}
 <button disabled={busy} className="w-full rounded border p-2" onClick={()=>setOpen(false)}>{t("Close","关闭")}</button></section></div>}</>;
}
