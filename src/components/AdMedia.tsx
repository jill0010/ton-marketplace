import {useEffect,useState} from "react";
import {adMediaUrl} from "../lib/ads-media";
import {useLanguage} from "../lib/useLanguage";
export function AdMedia({value,className=""}:{value?:string|null;className?:string}){
 const {t}=useLanguage(),url=adMediaUrl(value),animated=url?.startsWith("data:image/gif;")===true;
 const [playing,setPlaying]=useState(()=>!matchMedia("(prefers-reduced-motion: reduce)").matches);
 useEffect(()=>{const q=matchMedia("(prefers-reduced-motion: reduce)");const change=()=>{if(q.matches)setPlaying(false)};q.addEventListener("change",change);return()=>q.removeEventListener("change",change)},[]);
 if(!url)return null;
 return <div className="w-full min-w-0 space-y-1">{(!animated||playing)&&<img className={"w-full object-contain rounded "+className} alt="" loading="lazy" src={url}/>}
 {animated&&<button type="button" className="text-xs text-zinc-400 underline" onClick={()=>setPlaying(x=>!x)}>{playing?t("Hide animation","隐藏动画"):t("Play animation","播放动画")}</button>}</div>;
}
