import { useState } from "react";
import { Address, fromNano } from "@ton/core";
import { supabase } from "../lib/supabase";
import { useLanguage } from "../lib/useLanguage";
type Quote={grossNano:string;reserveNano:string;totalNano:string;feeBps:number;platformFeeNano:string;sellerProceedsNano:string};
export function isV4CatalogAddress(address: string | null | undefined) {
  try {
    const target=import.meta.env.VITE_V4_MAINNET_MARKETPLACE_ADDRESS;
    return !!address && !!target && Address.parse(address).equals(Address.parse(target));
  } catch {return false;}
}
export function V4CheckoutPreview({productId,marketplace}:{productId:string;marketplace:string}) {
  const {t}=useLanguage();
  const [quote,setQuote]=useState<Quote|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const enabled=import.meta.env.VITE_V4_CHECKOUT_PREVIEW_ENABLED==="true";
  async function load() {
    if(busy||!enabled)return;
    setBusy(true);setMessage("");setQuote(null);
    try{
      const {data,error}=await supabase.functions.invoke("marketplace-v2-state",{body:{action:"checkout-preview-v4",product_uuid:productId}});
      if(error||data?.success!==true||data.network!=="mainnet"||data.chain_version!=="v4"||data.product_uuid!==productId||
        data.marketplace_address!==Address.parse(marketplace).toRawString()||data.may_broadcast!==false||
        !Number.isInteger(data.feeBps)||data.feeBps<0||data.feeBps>500)throw Error(t("V4 quote unavailable","V4 报价暂不可用"));
      for(const x of [data.grossNano,data.reserveNano,data.totalNano,data.platformFeeNano,data.sellerProceedsNano])if(typeof x!=="string"||!/^\d{1,37}$/.test(x))throw Error("Invalid quote");
      const gross=BigInt(data.grossNano),fee=gross*BigInt(data.feeBps)/10000n;
      if(gross<=0n||data.reserveNano!=="200000000"||BigInt(data.totalNano)!==gross+200000000n||
        BigInt(data.platformFeeNano)!==fee||BigInt(data.sellerProceedsNano)!==gross-fee)throw Error("Invalid quote amounts");
      setQuote(data);
    }catch(e){setMessage(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  }
  return <section className="space-y-3 rounded-2xl border border-white/10 p-4">
    <h2 className="font-semibold text-white">{t("V4 escrow checkout","V4 链上托管购买")}</h2>
    <p className="text-sm text-zinc-400">{t("Preview only. V4 payments are not released.","仅供报价预览，V4 购买付款尚未开放。")}</p>
    {enabled&&<button type="button" disabled={busy} onClick={()=>void load()} className="w-full rounded-lg bg-sky-600 p-3 text-white disabled:opacity-50">{busy?t("Reading…","正在读取…"):t("Read chain quote","读取链上报价")}</button>}
    {quote&&<div className="space-y-1 text-sm text-zinc-300">
      <p>{t("Price","售价")}: {fromNano(BigInt(quote.grossNano))} TON</p>
      <p>{t("Reserve","预留金")}: {fromNano(BigInt(quote.reserveNano))} TON</p>
      <p>{t("Total","合计")}: {fromNano(BigInt(quote.totalNano))} TON</p>
      <p>{t("Seller-paid platform fee","卖家承担的平台费")}: {(quote.feeBps/100).toFixed(2)}% · {fromNano(BigInt(quote.platformFeeNano))} TON</p>
      <p>{t("Estimated seller proceeds","预计卖家实收")}: {fromNano(BigInt(quote.sellerProceedsNano))} TON</p>
    </div>}
    {message&&<p role="status" className="text-sm text-zinc-400">{message}</p>}
  </section>;
}
