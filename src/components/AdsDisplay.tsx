import {createContext,useContext,useEffect,useRef,useState,type PropsWithChildren} from "react";
import {Link} from "react-router-dom";
import {adsCall,type AdContent} from "../lib/ads";
import {useLanguage} from "../lib/useLanguage";
const DisplayContext=createContext<AdContent[]>([]);
export function AdsDisplayProvider({children}:PropsWithChildren){
 const {language}=useLanguage();const [result,setResult]=useState<{language:string;items:AdContent[]}|null>(null);
 useEffect(()=>{let active=true;const load=()=>void adsCall<{items:AdContent[]}>({action:"display",language}).then(r=>{if(active)setResult({language,items:r.items})}).catch(()=>{if(active)setResult(null)});load();const timer=window.setInterval(load,60000);return()=>{active=false;clearInterval(timer)}},[language]);
 return <DisplayContext.Provider value={result?.language===language?result.items:[]}>{children}</DisplayContext.Provider>;
}
function AdLink({item,label}:{item:AdContent;label:string}){
 return item.target_url.startsWith("/")?<Link className="text-sm text-sky-300 hover:underline" to={item.target_url}>{label}</Link>:<a className="text-sm text-sky-300 hover:underline" href={item.target_url} target="_blank" rel="noopener noreferrer sponsored">{label} ↗</a>;
}
function useRotation(items:AdContent[],interval:number,random:boolean,enabled=true){
 const [index,setIndex]=useState(0),[visible,setVisible]=useState(false),[paused,setPaused]=useState(false);
 const ref=useRef<HTMLDivElement>(null);const fingerprint=items.map(x=>x.id).join(",");
 useEffect(()=>{setIndex(random&&items.length?Math.floor(Math.random()*items.length):0)},[fingerprint,random,items.length]);
 useEffect(()=>{const el=ref.current;if(!el)return;const observer=new IntersectionObserver(es=>setVisible(es[0]?.isIntersecting===true),{threshold:0.5});observer.observe(el);return()=>observer.disconnect()},[fingerprint]);
 useEffect(()=>{if(!enabled||paused||!visible||items.length<2||matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const timer=window.setInterval(()=>{if(!document.hidden)setIndex(i=>random?(i+1+Math.floor(Math.random()*(items.length-1)))%items.length:(i+1)%items.length)},interval);return()=>clearInterval(timer)},[enabled,paused,visible,items.length,interval,random]);
 return {ref,index,item:items[index%Math.max(1,items.length)],setIndex,setPaused};
}
export function OfficialHero(){
 const {t}=useLanguage(),items=useContext(DisplayContext).filter(x=>x.placement==="hero"&&(!x.ends_at||Date.parse(x.ends_at)>Date.now()));
 const [running,setRunning]=useState(true);const rot=useRotation(items,12000,false,running);
 return <div ref={rot.ref} onMouseEnter={()=>rot.setPaused(true)} onMouseLeave={()=>rot.setPaused(false)} onFocus={()=>rot.setPaused(true)} onBlur={()=>rot.setPaused(false)} className="relative min-h-[210px] rounded-3xl border border-white/10 bg-gradient-to-br from-white/[0.06] to-transparent px-6 py-8">
 <p className="text-xs font-medium tracking-wider text-sky-300">{rot.item?t("Marketplace announcement","商城官方消息"):"NFT MARKET"}</p>
 <h1 className="mt-3 max-w-3xl break-words text-2xl font-medium tracking-tight text-white sm:text-4xl">{rot.item?.title??t("Explore Usernames, Numbers, Gifts and Telegram Premium","浏览匿名号码、用户名、收藏礼物与 Telegram 高级版")}</h1>
 <p className="mt-3 max-w-2xl break-words text-sm text-zinc-400">{rot.item?.description??t("Browse digital assets and marketplace services.","浏览数字资产与商城服务。")}</p>
 {rot.item&&<div className="mt-4"><AdLink item={rot.item} label={t("Learn more","了解更多")}/></div>}
 {items.length>1&&<div className="mt-5 flex items-center justify-center gap-3 text-xs"><button aria-label="Previous" onClick={()=>rot.setIndex(i=>(i+items.length-1)%items.length)}>‹</button><span>{rot.index%items.length+1} / {items.length}</span><button aria-label="Next" onClick={()=>rot.setIndex(i=>(i+1)%items.length)}>›</button><button className="rounded border border-white/15 px-2 py-1" onClick={()=>setRunning(x=>!x)}>{running?t("Pause","暂停"):t("Resume","继续")}</button></div>}
 </div>;
}
export function OfficialNotice(){
 const {t}=useLanguage();const items=useContext(DisplayContext).filter(x=>x.placement==="notice"&&(!x.ends_at||Date.parse(x.ends_at)>Date.now()));
 const item=items.find(x=>x.kind==="urgent")??items[0];
 if(!item)return null;
 return <div role={item.kind==="urgent"?"alert":"status"} className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 border-b border-white/10 bg-sky-950/30 px-4 py-2 text-sm"><strong>{t(item.kind==="urgent"?"Urgent notice":"Marketplace announcement",item.kind==="urgent"?"紧急通知":"平台公告")}</strong><span className="min-w-0 break-words">{item.title} · {item.description}</span><AdLink item={item} label={t("Learn more","了解更多")}/></div>;
}
export function AdSlot({placement}:{placement:string}){
 const {t}=useLanguage();const items=useContext(DisplayContext).filter(x=>x.placement===placement&&(!x.ends_at||Date.parse(x.ends_at)>Date.now()));
 const [closed,setClosed]=useState(()=>{try{return sessionStorage.getItem("ads-hide-"+placement)==="1"}catch{return false}});
 const fixed=items.filter(x=>x.kind==="fixed");
 const curated=items.filter(x=>x.kind!=="fixed"&&x.kind!=="free");
 const rotation=closed?curated:fixed.length?[...curated,...fixed]:items;
 const rot=useRotation(rotation,60000+({L1:0,L2:4000,L3:8000,R1:12000,R2:16000,R3:20000}[placement as "L1"]??0),true,true);
 if(!rot.item||closed&&(rot.item.kind==="free"||rot.item.kind==="fixed"))return null;
 return <div ref={rot.ref} onMouseEnter={()=>rot.setPaused(true)} onMouseLeave={()=>rot.setPaused(false)} onFocus={()=>rot.setPaused(true)} onBlur={()=>rot.setPaused(false)} className="min-w-0 rounded-xl border border-white/10 bg-[#151923] p-3">
 <div className="flex items-center justify-between gap-2"><span className="text-[10px] uppercase tracking-wide text-zinc-400">{["free","fixed"].includes(rot.item.kind)?t("Sponsored","赞助广告"):t("Marketplace promotion","商城官方推广")}</span>{["free","fixed"].includes(rot.item.kind)&&<button className="px-2 text-zinc-400" aria-label={t("Close ad","关闭广告")} onClick={()=>{setClosed(true);try{sessionStorage.setItem("ads-hide-"+placement,"1")}catch{/* session only */}}}>×</button>}</div>
 <p className="mt-2 break-words text-sm font-semibold">{rot.item.title}</p><p className="mt-1 break-words text-xs text-zinc-400">{rot.item.description}</p><div className="mt-3"><AdLink item={rot.item} label={t("Learn more","了解更多")}/></div>
 </div>;
}
export function AdRail({side}:{side:"L"|"R"}){return <aside className="sticky top-[var(--market-header-offset,76px)] self-start space-y-3 [@media(max-height:650px)]:[&>*:nth-child(n+2)]:hidden [@media(max-height:850px)]:[&>*:nth-child(n+3)]:hidden">{[1,2,3].map(n=><AdSlot key={n} placement={side+n}/>)}</aside>}
