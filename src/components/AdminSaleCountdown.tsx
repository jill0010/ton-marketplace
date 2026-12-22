import {useContext} from "react";
import {MarketCounter,MarketTime,useMarketValue} from "./MarketCountdown";
import {useLanguage} from "../lib/useLanguage";
import type {Product} from "../types/product";
import {manualSaleCycleEnd} from "../../supabase/functions/_shared/marketplace-v4-sale-terms.ts";

export function AdminSaleCountdown({product}:{product:Product}){
 const {t}=useLanguage();
 // Preserve the configured renewable cycle. It is not a sale expiry.
 const clock=useContext(MarketTime);
 const end=useMarketValue(now=>manualSaleCycleEnd(product,now*1000)??0,
  manualSaleCycleEnd(product,clock.read()*1000)!==null);
 if(!end)return null;
 return <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-zinc-300">
  <span>{t("Current sale cycle","本轮出售倒计时")} · {t("Auto-renews","自动续期")}</span>
  <MarketCounter end={Math.floor(end/1000)}/>
  <p className="mt-1 text-xs text-zinc-400">{t("Continues for sale after the timer resets, until sold or delisted.","本轮结束后继续出售，直到成交或手动下架。")}</p>
 </div>;
}
