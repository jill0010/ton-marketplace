import {useEffect,useState} from "react";
import {useLanguage} from "../lib/useLanguage";
import type {Product} from "../types/product";
import {manualSaleCycleEnd} from "../../supabase/functions/_shared/marketplace-v4-sale-terms.ts";

export function AdminSaleCountdown({product}:{product:Product}){
 const {t}=useLanguage();
 const [now,setNow]=useState(Date.now);
 const enabled=manualSaleCycleEnd(product,Date.now())!==null;
 useEffect(()=>{
  if(!enabled)return;
  setNow(Date.now());
  const timer=window.setInterval(()=>setNow(Date.now()),1000);
  return()=>window.clearInterval(timer);
 },[enabled,product.id]);
 const end=manualSaleCycleEnd(product,now);
 if(end===null)return null;
 const seconds=Math.max(0,Math.ceil((end-now)/1000));
 const days=Math.floor(seconds/86400),hours=Math.floor(seconds/3600)%24,minutes=Math.floor(seconds/60)%60;
 const time=[hours,minutes,seconds%60].map(v=>String(v).padStart(2,"0")).join(":");
 return <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-zinc-300">
  <span>{t("Current sale cycle","本轮出售倒计时")} · {t("Auto-renews","自动续期")}</span>
  <span className="ml-2 font-semibold tabular-nums text-white">{days>0?days+t("d ","天 "):""}{time}</span>
  <p className="mt-1 text-xs text-zinc-400">{t("Continues for sale after the timer resets, until sold or delisted.","本轮结束后继续出售，直到成交或手动下架。")}</p>
 </div>;
}
