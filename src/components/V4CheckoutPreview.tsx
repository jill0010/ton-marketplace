import { useEffect, useRef, useState } from "react";
import {V4SaleCountdown,useSaleClock} from "./V4SaleCountdown";
import { buildV4WalletPurchase } from "../lib/marketplaceV4Purchase";
import { Address, fromNano } from "@ton/core";
import { supabase, anonymousSupabase, ensureAnonymousSession } from "../lib/supabase";
import { useTonConnectUI } from "@tonconnect/ui-react";
import { useVerifiedTonWallet } from "../hooks/useVerifiedTonWallet";
import { useLanguage } from "../lib/useLanguage";
type Quote={product_id:string;grossNano:string;reserveNano:string;totalNano:string;feeBps:number;platformFeeNano:string;sellerProceedsNano:string;expires_at:number;anchor_micros:string};
export function isV4CatalogAddress(address: string | null | undefined) {
  try {
    const target=import.meta.env.VITE_V4_MAINNET_MARKETPLACE_ADDRESS;
    return !!address && !!target && Address.parse(address).equals(Address.parse(target));
  } catch {return false;}
}
export function V4CheckoutPreview({productId,marketplace}:{productId:string;marketplace:string}) {
  const {t}=useLanguage();
  const [walletUi]=useTonConnectUI();
  const {isWalletVerified,connectAndVerifyWallet,connecting,verifying}=useVerifiedTonWallet();
  const [quote,setQuote]=useState<Quote|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const enabled=import.meta.env.VITE_V4_CHECKOUT_PREVIEW_ENABLED==="true";
  const intentEnabled=import.meta.env.VITE_V4_PURCHASE_INTENT_ENABLED==="true";
  const paymentEnabled=intentEnabled&&import.meta.env.VITE_V4_WALLET_CHECKOUT_ENABLED==="true";
  const lock=useRef(false);
  const reading=useRef(false);
  const remaining=useSaleClock(quote?.expires_at??0);
  const expired=!!quote?.expires_at&&remaining===0;
  const pendingKey=(buyer:string)=>"ton-marketplace-v4-buy-pending:"+Address.parse(marketplace).toRawString()+":"+productId+":"+Address.parse(buyer).toRawString();
  async function load() {
    if(lock.current||reading.current||!enabled)return;
    reading.current=true;setBusy(true);setMessage("");setQuote(null);
    try{
      const {data,error}=await supabase.functions.invoke("marketplace-v2-state",{body:{action:"checkout-preview-v4",product_uuid:productId}});
      if(error||data?.success!==true||data.network!=="mainnet"||data.chain_version!=="v4"||data.product_uuid!==productId||
        data.marketplace_address!==Address.parse(marketplace).toRawString()||data.may_broadcast!==false||
        typeof data.product_id!=="string"||!(/^[1-9][0-9]{0,19}$/.test(data.product_id))||
        !Number.isSafeInteger(data.expires_at)||data.expires_at<0||data.expires_at>0xffffffff||
        typeof data.anchor_micros!=="string"||!/^\d{1,16}$/.test(data.anchor_micros)||BigInt(data.anchor_micros)>1000000000000000n||
        !Number.isInteger(data.feeBps)||data.feeBps<0||data.feeBps>500)throw Error(t("V4 quote unavailable","V4 报价暂不可用"));
      for(const x of [data.grossNano,data.reserveNano,data.totalNano,data.platformFeeNano,data.sellerProceedsNano])if(typeof x!=="string"||!/^\d{1,37}$/.test(x))throw Error("Invalid quote");
      const gross=BigInt(data.grossNano),fee=gross*BigInt(data.feeBps)/10000n;
      if(gross<=0n||data.reserveNano!=="200000000"||BigInt(data.totalNano)!==gross+200000000n||
        BigInt(data.platformFeeNano)!==fee||BigInt(data.sellerProceedsNano)!==gross-fee)throw Error("Invalid quote amounts");
      setQuote(data);
    }catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{reading.current=false;setBusy(false);}
  }
  useEffect(()=>{
    if(!enabled)return;
    void load();
    const timer=setInterval(()=>void load(),30000);
    return()=>clearInterval(timer);
    // Wallet requests are never initiated by this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[enabled,productId,marketplace]);
  async function prepare(){
    if(busy||reading.current||lock.current||!intentEnabled||!quote||expired||(quote.expires_at>0&&quote.expires_at<=Math.floor(Date.now()/1000))||!isWalletVerified)return;
    const wallet=walletUi.wallet;
    if(!wallet||wallet.account.chain!=="-239")return;
    lock.current=true;setBusy(true);setMessage("");
    try{
      const key=pendingKey(wallet.account.address);
      if(paymentEnabled&&localStorage.getItem(key))throw Error(t("A previous payment request is unresolved. Do not pay again.","已有未确认付款请求，请勿重复付款。"));
      await ensureAnonymousSession();
      const {data,error}=await anonymousSupabase.functions.invoke("marketplace-v2-state",{body:{action:"prepare-purchase-v4",
        product_uuid:productId,wallet_address:wallet.account.address,price_nano:quote.grossNano,
        request_wallet:paymentEnabled,expected_fee_bps:quote.feeBps}});
      if(error||data?.success!==true||data.chain_version!=="v4"||data.network!=="mainnet"||
         data.product_uuid!==productId||data.marketplace_address!==Address.parse(marketplace).toRawString()||
         data.buyer_wallet_raw!==Address.parse(wallet.account.address).toRawString()||
         data.grossNano!==quote.grossNano||data.maySign!==false||data.mayBroadcast!==false)
        throw Error(t("Purchase registration unavailable; no payment sent.","购买登记暂不可用，未发送付款。"));
      if(!paymentEnabled){
        setMessage(t("Unsigned purchase request registered. Payment remains disabled.","未签名购买请求已登记，当前仍未开放付款。"));return;
      }
      if(walletUi.wallet?.account.address!==wallet.account.address||walletUi.wallet?.account.chain!=="-239")throw Error("Buyer wallet changed");
      const tx=buildV4WalletPurchase({response:data,quote,productUuid:productId,
        marketplace:import.meta.env.VITE_V4_MAINNET_MARKETPLACE_ADDRESS??"",escrow:import.meta.env.VITE_V4_MAINNET_ESCROW_ADDRESS??"",
        wallet:wallet.account.address,chain:wallet.account.chain,now:Math.floor(Date.now()/1000)});
      // Server claim is authoritative across tabs; local marker remains if the wallet outcome is unknown.
      localStorage.setItem(key,JSON.stringify({intent:data.intent_id,query:data.query_id,deadline:data.deadline_seconds}));
      setMessage(t("Confirm the exact amount in your wallet.","请在钱包中确认实际付款金额。"));
      await walletUi.sendTransaction(tx);
      setMessage(t("Wallet request sent. Wait for chain order confirmation; do not pay again.","钱包请求已发送，订单以链上确认为准，请勿重复付款。"));
    }catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{lock.current=false;setBusy(false);}
  }
  return <section className="space-y-3 rounded-2xl border border-white/10 p-4">
    <h2 className="font-semibold text-white">{t("V4 escrow checkout","V4 链上托管购买")}</h2>
    <p className="text-sm text-zinc-400">{paymentEnabled?t("The connected wallet must confirm the payment. Order status is determined on-chain.","付款须由已连接的钱包确认，订单状态以链上结果为准。"):t("Preview only. V4 payments are not released.","仅供报价预览，V4 购买付款尚未开放。")}</p>
    {enabled&&<button type="button" disabled={busy} onClick={()=>void load()} className="w-full rounded-lg bg-sky-600 p-3 text-white disabled:opacity-50">{busy?t("Reading…","正在读取…"):t("Read chain quote","读取链上报价")}</button>}
    {quote&&<div className="space-y-1 text-sm text-zinc-300">
      {quote.expires_at>0&&<p className="text-sky-300"><V4SaleCountdown expiry={quote.expires_at}/></p>}
      {quote.anchor_micros!=="0"&&<p>{t("USDT anchor","USDT 锚定")}: {(BigInt(quote.anchor_micros)/1000000n).toString()}.{(BigInt(quote.anchor_micros)%1000000n).toString().padStart(6,"0")} USDT</p>}
      <p>{t("Price","售价")}: {fromNano(BigInt(quote.grossNano))} TON</p>
      <p>{t("Reserve","预留金")}: {fromNano(BigInt(quote.reserveNano))} TON</p>
      <p>{t("Total","合计")}: {fromNano(BigInt(quote.totalNano))} TON</p>
      <p>{t("Seller-paid platform fee","卖家承担的平台费")}: {(quote.feeBps/100).toFixed(2)}% · {fromNano(BigInt(quote.platformFeeNano))} TON</p>
      <p>{t("Estimated seller proceeds","预计卖家实收")}: {fromNano(BigInt(quote.sellerProceedsNano))} TON</p>
    </div>}
    {intentEnabled&&quote&&!expired&&(!isWalletVerified?<button type="button" disabled={busy||connecting||verifying} onClick={()=>void connectAndVerifyWallet()} className="w-full rounded-lg border border-white/15 p-3 text-white">{t("Connect verified wallet","连接并验证钱包")}</button>:<button type="button" disabled={busy} onClick={()=>void prepare()} className="w-full rounded-lg bg-sky-600 p-3 text-white">{paymentEnabled?t("Buy · confirm in wallet","购买 · 钱包确认"):t("Register purchase request","登记购买请求")}</button>)}
    {message&&<p role="status" className="text-sm text-zinc-400">{message}</p>}
  </section>;
}
