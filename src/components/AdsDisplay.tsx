import {createContext,useContext,useEffect,useRef,useState,type PropsWithChildren,type MouseEvent} from "react";
import {Link} from "react-router-dom";
import {AdMedia} from "./AdMedia";
import {adsCall,guestAdsCall,type AdContent} from "../lib/ads";
import {useLanguage} from "../lib/useLanguage";
import {adsText} from "../lib/ads-copy";
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet";
import {scheduleAds,rotationDelay} from "../lib/ads-scheduler";
const originalCopyLabels:Record<string,string>={en:"Original text",zh:"原文", "zh-TW":"原文",ru:"Оригинальный текст",ar:"النص الأصلي",ja:"原文",fr:"Texte original",es:"Texto original"};
const DisplayContext=createContext<AdContent[]>([]);
const ScheduleContext=createContext<{items:Record<string,AdContent>;hide:(slot:string)=>void;hold:(slot:string,on:boolean)=>void;click:()=>void}>({items:{},hide:()=>{},hold:()=>{},click:()=>{}});
export function AdsDisplayProvider({children}:PropsWithChildren){
 const {language}=useLanguage();const [result,setResult]=useState<{language:string;items:AdContent[]}|null>(null);
 const [round,setRound]=useState(0),[clicks,setClicks]=useState(0),[held,setHeld]=useState<string[]>([]),[hidden,setHidden]=useState<string[]>(()=>{try{return ["L1","R1","L2","R2","L3","R3","L4","R4","L5","R5","L6","R6","mobile"].filter(s=>sessionStorage.getItem("ads-hide-"+s)==="1")}catch{return []}});
 useEffect(()=>{setRound(0);setClicks(0)},[language]);
 const delay=rotationDelay(round,clicks,result?.language===language?result.items:[]);
 // A cache refresh with unchanged timing must not postpone the next rotation.
 useEffect(()=>{if(held.length||matchMedia("(prefers-reduced-motion: reduce)").matches)return;const id=window.setInterval(()=>{if(!document.hidden)setRound(n=>n+1)},delay);return()=>clearInterval(id)},[round,held.length,delay,language]);
 useEffect(()=>{let active=true;const load=()=>void adsCall<{items:AdContent[]}>({action:"display",language}).then(r=>{if(active)setResult({language,items:r.items})}).catch(()=>{if(active)setResult(null)});load();const timer=window.setInterval(load,60000);return()=>{active=false;clearInterval(timer)}},[language]);
 const items=result?.language===language?result.items:[];
 const scheduled=scheduleAds(items,round,Date.now(),new Set(hidden));
 return <DisplayContext.Provider value={items}><ScheduleContext.Provider value={{items:scheduled,hide:slot=>setHidden(old=>old.includes(slot)?old:[...old,slot]),hold:(slot,on)=>setHeld(old=>on?(old.includes(slot)?old:[...old,slot]):old.filter(x=>x!==slot)),click:()=>setClicks(n=>n+1)}}>{children}</ScheduleContext.Provider></DisplayContext.Provider>;
}
function AdLink({item,label,onClick}:{item:AdContent;label:string;onClick?:(event:MouseEvent<HTMLAnchorElement>)=>void}){
 return item.target_url.startsWith("/")?<Link className="text-sm text-sky-300 hover:underline" to={item.target_url}>{label}</Link>:<a className="text-sm text-sky-300 hover:underline" href={item.target_url} onClick={e=>{if(e.nativeEvent.isTrusted)onClick?.(e)}} target="_blank" rel="noopener noreferrer sponsored">{label} ↗</a>;
}
function useRotation(items:AdContent[],interval:number,random:boolean,enabled=true){
 const [index,setIndex]=useState(0),[visible,setVisible]=useState(false),[paused,setPaused]=useState(false);
 const ref=useRef<HTMLDivElement>(null);const fingerprint=items.map(x=>x.id).join(",");
 useEffect(()=>{setIndex(random&&items.length?Math.floor(Math.random()*items.length):0)},[fingerprint,random,items.length]);
 useEffect(()=>{const el=ref.current;if(!el)return;const observer=new IntersectionObserver(es=>setVisible(es[0]?.isIntersecting===true&&es[0].intersectionRatio>=0.5),{threshold:0.5});observer.observe(el);return()=>observer.disconnect()},[fingerprint]);
 useEffect(()=>{if(!enabled||paused||!visible||items.length<2||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const timer=window.setInterval(()=>{if(!document.hidden)setIndex(i=>random?(i+1+Math.floor(Math.random()*(items.length-1)))%items.length:(i+1)%items.length)},interval);return()=>clearInterval(timer)},[enabled,paused,visible,items.length,interval,random]);
 return {ref,index,item:items[index%Math.max(1,items.length)],setIndex,setPaused,visible};
}
export function OfficialHero(){
 const {t}=useLanguage(),items=useContext(DisplayContext).filter(x=>x.placement==="hero"&&(!x.ends_at||Date.parse(x.ends_at)>Date.now()));
 const [running,setRunning]=useState(true);const rot=useRotation(items,12000,false,running);
 const media=rot.item?.image_png;
 return <div ref={rot.ref} onMouseEnter={()=>rot.setPaused(true)} onMouseLeave={()=>rot.setPaused(false)} onFocus={()=>rot.setPaused(true)} onBlur={()=>rot.setPaused(false)} className="relative min-h-[210px] rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.06] to-transparent px-6 py-8">
 <div className={media?"grid min-w-0 items-center gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,32%)] md:gap-6":"min-w-0"}>
 <div className="min-w-0">
 <p className="text-xs font-medium tracking-wider text-sky-300">{rot.item?t("Marketplace announcement","商城官方消息"):t("NFT MARKET","NFT 市场")}</p>
 <h1 className="mt-3 max-w-3xl break-words text-2xl font-medium tracking-tight text-white [overflow-wrap:anywhere] sm:text-4xl">{rot.item?.title??t("Explore Usernames, Numbers, Gifts and Telegram Premium","浏览匿名号码、用户名、收藏礼物与 Telegram 高级版")}</h1>
 <p className="mt-3 max-w-2xl break-words text-sm text-zinc-400">{rot.item?.description??t("Browse digital assets and marketplace services.","浏览数字资产与商城服务。")}</p>
 {rot.item&&<div className="mt-4"><AdLink item={rot.item} label={t("Learn more","了解更多")}/></div>}
 </div>
 {media&&<div className="mx-auto w-full min-w-0 max-w-[320px] overflow-hidden rounded-xl border border-white/10 bg-black/15 p-2 md:mx-0 md:justify-self-end"><AdMedia key={rot.item?.id} value={media} className="aspect-video max-h-48"/></div>}
 </div>
 {items.length>1&&<div className="mt-5 flex items-center justify-center gap-3 text-xs"><button aria-label={t("Previous","上一项")} onClick={()=>rot.setIndex(i=>(i+items.length-1)%items.length)}>‹</button><span>{rot.index%items.length+1} / {items.length}</span><button aria-label={t("Next","下一项")} onClick={()=>rot.setIndex(i=>(i+1)%items.length)}>›</button><button className="rounded border border-white/15 px-2 py-1" onClick={()=>setRunning(x=>!x)}>{running?t("Pause","暂停"):t("Resume","继续")}</button></div>}
 </div>;
}
export function OfficialNotice(){
 const {t}=useLanguage();const items=useContext(DisplayContext).filter(x=>x.placement==="notice"&&(!x.ends_at||Date.parse(x.ends_at)>Date.now()));
 const item=items.find(x=>x.kind==="urgent")??items[0];
 if(!item)return null;
 return <div role={item.kind==="urgent"?"alert":"status"} className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 border-b border-white/10 bg-sky-950/30 px-4 py-2 text-sm"><strong>{t(item.kind==="urgent"?"Urgent notice":"Marketplace announcement",item.kind==="urgent"?"紧急通知":"平台公告")}</strong><span className="min-w-0 break-words">{item.title} · {item.description}</span>{item.image_png&&<div className="w-32"><AdMedia value={item.image_png} className="max-h-24"/></div>}<AdLink item={item} label={t("Learn more","了解更多")}/></div>;
}
export function AdSlot({placement}:{placement:string}){
 const {t,language}=useLanguage(),w=useVerifiedTonWallet(),schedule=useContext(ScheduleContext);
 const [closed,setClosed]=useState(()=>{try{return sessionStorage.getItem("ads-hide-"+placement)==="1"}catch{return false}});
 const mobile=placement==="mobile";
 const selected=schedule.items[placement];
 const rot=useRotation(selected?[selected]:[],20000,false,false);
 const holdRef=useRef(schedule.hold);holdRef.current=schedule.hold;
 useEffect(()=>()=>holdRef.current(placement,false),[placement]);
 const identity=(w.isWalletVerified?w.walletVerification?.address:null)??null;
 const guestAllowed=!identity&&rot.item?.anonymous_cpc_enabled===true;
 const candidate=rot.item?.kind==="cpc"?rot.item.id:null;
 const [documentVisible,setDocumentVisible]=useState(!document.hidden);
 const [reportMessage,setReportMessage]=useState("");
 const [menuItem,setMenuItem]=useState<string|null>(null),[aboutItem,setAboutItem]=useState<string|null>(null);
 async function reportAd(id:string){if(!identity){setReportMessage(adsText(language,"verifyReport"));return;}const category=window.prompt(t("Reason: scam, adult, misleading, impersonation, malicious, other","举报类别：scam 诈骗、adult 违规、misleading 虚假宣传、impersonation 仿冒、malicious 恶意链接、other 其他"),"scam");if(!category||!["scam","adult","misleading","impersonation","malicious","other"].includes(category))return;const detail=window.prompt(adsText(language,"details"),"");if(detail===null)return;try{await adsCall({action:"report",wallet:identity,id,category,detail:detail.slice(0,500)});setReportMessage(adsText(language,"reportReceived"))}catch{setReportMessage(adsText(language,"reportUnavailable"))}}

 useEffect(()=>{const sync=()=>setDocumentVisible(!document.hidden);document.addEventListener("visibilitychange",sync);return()=>document.removeEventListener("visibilitychange",sync)},[]);
 const receiptRef=useRef<{receipt:string;campaign:string;language:string;wallet:string|null}|null>(null);
 const clickPending=useRef(false);
 useEffect(()=>{
  receiptRef.current=null;
  if((!identity&&!guestAllowed)||!candidate||!rot.visible||!documentVisible||closed)return;
  const wallet=identity,campaign=candidate;
  let active=true,timer:number|undefined;
  const pause=(ms:number)=>new Promise<void>(resolve=>{timer=window.setTimeout(resolve,ms)});
  async function bounded<T>(request:Promise<T>):Promise<T>{
   let deadline:number|undefined;
   try{return await Promise.race([request,new Promise<never>((_,reject)=>{deadline=window.setTimeout(()=>reject(Error("CPC request timeout")),(wallet?10000:20000))})]);}
   finally{if(deadline!==undefined)clearTimeout(deadline)}
  }
  const eligible=()=>active&&!document.hidden;
  void (async()=>{
   for(let attempt=0;attempt<3&&eligible();attempt++){
    try{
     const r=await bounded(wallet?adsCall<{receipt:string|null}>({action:"cpc-view-start",wallet,id:campaign,language,placement}):guestAdsCall<{receipt:string|null}>({action:"guest-view-start",id:campaign,language,placement}));
     if(!eligible())return;
     if(!r.receipt)return;
     // Confirm only after the card remains visible; retry idempotently on transient rejection.
     await pause(1800);
     if(!eligible())return;
     const x=await bounded(wallet?adsCall<{accepted:boolean}>({action:"cpc-view-visible",wallet,receipt:r.receipt}):guestAdsCall<{accepted:boolean}>({action:"guest-view-visible",receipt:r.receipt}));
     if(!eligible())return;
     if(x.accepted){receiptRef.current={receipt:r.receipt,campaign,language,wallet};return;}
    }catch(error){if(!wallet&&eligible()){const code=error instanceof Error&&/^guest_[a-z_]{1,60}$/.test(error.message)?error.message:"guest_transport_unavailable";console.warn("Ads guest exposure:",code)}/* bounded retry while this same card remains visible */}
    if(eligible()&&attempt<2)await pause(1500);
   }
  })();
  return()=>{active=false;if(timer!==undefined)clearTimeout(timer);receiptRef.current=null};
 },[identity,guestAllowed,candidate,language,placement,rot.visible,documentVisible,closed]);
 function recordClick(event:MouseEvent<HTMLAnchorElement>){
  if(!candidate)return;
  if(clickPending.current){event.preventDefault();return;}
  const r=receiptRef.current;
  if(!r||(!identity&&!guestAllowed)||r.wallet!==identity||r.campaign!==candidate||r.language!==language||!rot.visible||document.hidden){return;}
  // Capture the verified receipt before navigation. Keep the page active until the
  // server acknowledges the click or a bounded timeout expires. The destination
  // is the original link; no automatic second debit request.
  event.preventDefault();
  const destination=event.currentTarget.href;
  clickPending.current=true;schedule.hold(placement,true);receiptRef.current=null;
  void (async()=>{
   let deadline:number|undefined;
   try{
    const x=await Promise.race([identity?adsCall<{accepted:boolean}>({action:"cpc-click",wallet:identity,receipt:r.receipt}):guestAdsCall<{accepted:boolean}>({action:"guest-click",receipt:r.receipt}),new Promise<never>((_,reject)=>{deadline=window.setTimeout(()=>reject(Error("Click confirmation timeout")),10000)})]);
    if(x.accepted)schedule.click();
   }catch{/* No retry or second debit; authoritative ledger remains in the advertiser dashboard. */}
   finally{if(deadline!==undefined)clearTimeout(deadline);clickPending.current=false;schedule.hold(placement,false);window.location.assign(destination)}
  })();
 }
 if(!rot.item||closed&&["free","fixed","cpc"].includes(rot.item.kind))return null;
 return <div ref={rot.ref} onPointerEnter={e=>{if(e.pointerType==="mouse")schedule.hold(placement,true)}} onPointerLeave={e=>{if(e.pointerType==="mouse"&&!clickPending.current)schedule.hold(placement,false)}} onFocus={()=>schedule.hold(placement,true)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)&&!clickPending.current)schedule.hold(placement,false)}} className={"flex w-full min-w-0 flex-col rounded-xl border border-white/10 bg-[#151923] "+(mobile?"px-3 py-1.5 shadow-lg":"p-3 min-[1200px]:min-h-36 min-[1600px]:p-4")}>
 <div className="flex items-center justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-zinc-400">{["free","fixed","cpc"].includes(rot.item.kind)?adsText(language,"sponsored"):adsText(language,"official")}</span>{["free","fixed","cpc"].includes(rot.item.kind)&&<button className="px-2 text-zinc-400" aria-label={adsText(language,"options")} aria-expanded={menuItem===rot.item.id} onClick={()=>{setMenuItem(menuItem===rot.item.id?null:rot.item.id);setAboutItem(null)}}>⋯</button>}</div>
 {menuItem===rot.item.id&&["free","fixed","cpc"].includes(rot.item.kind)&&<div className="space-y-2 rounded border border-white/10 p-2 text-xs"><button className="block underline" onClick={()=>setAboutItem(aboutItem===rot.item.id?null:rot.item.id)}>{adsText(language,"about")}</button>{aboutItem===rot.item.id&&<p className="break-all">{t("Shown based on the selected interface language and placement. Destination: ","按所选界面语言和广告位展示。目标地址：")}{rot.item.target_url}</p>}{["fixed","cpc"].includes(rot.item.kind)&&<button className="block underline" onClick={()=>void reportAd(rot.item.campaign_id??rot.item.id)}>{adsText(language,"report")}</button>}<button className="block underline" onClick={()=>{setClosed(true);schedule.hide(placement);schedule.hold(placement,false);setMenuItem(null);try{sessionStorage.setItem("ads-hide-"+placement,"1")}catch{/* session only */}}}>{adsText(language,"hide")}</button></div>}
 {reportMessage&&<p role="status" className="text-xs text-zinc-400">{reportMessage}</p>}
 <a className={"flex flex-1 min-w-0 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 hover:bg-white/[0.03] "+(mobile?"mt-1 flex-row items-center gap-2":"mt-2 flex-col")} href={rot.item.target_url} target={rot.item.target_url.startsWith("/")?undefined:"_blank"} rel="noopener noreferrer sponsored" onClick={e=>{if((e.target as HTMLElement).closest("button")){e.preventDefault();return;}if(e.nativeEvent.isTrusted)recordClick(e)}}>
 {rot.item.image_png&&<div className={mobile?"w-20 shrink-0":"w-full"}><AdMedia value={rot.item.image_png} className={mobile?"max-h-12":"max-h-56"}/></div>}
 <div className="min-w-0 flex-1"><p className={"break-words text-sm font-semibold [overflow-wrap:anywhere] "+(mobile?"line-clamp-2":"mt-2 min-[1600px]:text-base")}>{rot.item.title}</p><p className={"mt-1 break-words text-xs text-zinc-400 [overflow-wrap:anywhere] "+(mobile?"line-clamp-2":"min-[1600px]:text-sm")}>{rot.item.description}</p>{rot.item.copy_status==="original"&&<span className="mt-1 block text-[10px] text-zinc-500">{originalCopyLabels[language]??originalCopyLabels.en}</span>}</div></a>
 </div>;
}
export function AdRail({side}:{side:"L"|"R"}){return <aside className="sticky top-[var(--market-header-offset,76px)] max-h-[calc(100dvh-var(--market-header-offset,76px)-16px)] w-full min-w-0 self-start space-y-3 overflow-y-auto overscroll-contain [scrollbar-width:thin]">{[1,2,3,4,5,6].map(n=><AdSlot key={n} placement={side+n}/>)}</aside>}

/** One global viewport-fixed mobile slot. Reserve its measured height so the
 * last page content and footer stay reachable. Desktop never displays this slot. */
export function MobileAdBanner(){
 const {items}=useContext(ScheduleContext),{language}=useLanguage();
 const banner=useRef<HTMLDivElement>(null),[height,setHeight]=useState(0);
 const has=!!items.mobile;
 useEffect(()=>{
  const el=banner.current;if(!has||!el){setHeight(0);return;}
  const measure=()=>setHeight(Math.ceil(el.getBoundingClientRect().height));
  const observer=new ResizeObserver(measure);observer.observe(el);measure();
  return()=>observer.disconnect();
 },[has]);
 if(!has)return null;
 return <><div aria-hidden="true" className="shrink-0 min-[1200px]:hidden" style={{height}}/><div ref={banner} dir={language==="ar"?"rtl":"ltr"} className="fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-2xl px-2 pb-[max(4px,env(safe-area-inset-bottom))] min-[1200px]:hidden"><AdSlot placement="mobile"/></div></>;
}
