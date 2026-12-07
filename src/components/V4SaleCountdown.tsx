import {useEffect,useState} from "react";
import {useLanguage} from "../lib/useLanguage";
export function useSaleClock(expiry:number){
 const [now,setNow]=useState(()=>Math.floor(Date.now()/1000));
 useEffect(()=>{
  setNow(Math.floor(Date.now()/1000));
  if(!expiry)return;
  const timer=setInterval(()=>setNow(Math.floor(Date.now()/1000)),1000);
  return()=>clearInterval(timer);
 },[expiry]);
 return Math.max(0,expiry-now);
}
export function V4SaleCountdown({expiry}:{expiry:number}){
 const {t}=useLanguage(),remaining=useSaleClock(expiry);
 if(!expiry)return null;
 if(!remaining)return <span className="text-amber-300">{t("Sale ended","出售已到期")}</span>;
 const days=Math.floor(remaining/86400),hours=Math.floor(remaining/3600)%24,minutes=Math.floor(remaining/60)%60,seconds=remaining%60;
 return <span className="tabular-nums">{t("Ends in","剩余出售时间")} {days>0?days+t("d ","天 "):""}{[hours,minutes,seconds].map(n=>String(n).padStart(2,"0")).join(":")}</span>;
}
