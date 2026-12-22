import {useEffect,useMemo,useState} from "react"
import {listingEnd,type MarketSnapshot,type MarketCategory} from "../lib/market-filters"
import {useLanguage} from "../lib/useLanguage"

// One monotonic clock per server snapshot, including returns from detail pages.
// Only wake at a displayed minute boundary or during the last minute.
const received=new WeakMap<MarketSnapshot,number>()
export function useMarketClock(source?:MarketSnapshot){
  const [tick,setTick]=useState<{source:MarketSnapshot;now:number}>()
  useEffect(()=>{
    if(!source)return
    const ends=source.ordered.map(row=>listingEnd(row,source.now)).filter(end=>end!==undefined)
    if(!ends.length)return
    const start=received.get(source)??performance.now()
    received.set(source,start)
    let timer:number|undefined
    const update=()=>{
      window.clearTimeout(timer)
      const elapsed=performance.now()-start
      const now=source.now+Math.floor(elapsed/1000)
      setTick({source,now})
      let next=Infinity
      for(const end of ends){
        const remaining=end-now
        if(remaining>0)next=Math.min(next,remaining<=60?1:(remaining-1)%60+1)
      }
      if(Number.isFinite(next))timer=window.setTimeout(update,next*1000-elapsed%1000+10)
    }
    update()
    document.addEventListener("visibilitychange",update)
    return ()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",update)}
  },[source])
  const now=source&&tick?.source===source?tick.now:source?.now
  return useMemo(()=>source&&now!==undefined?{...source,now}:undefined,[source,now])
}

export function useListingEnds(market:MarketSnapshot|undefined,category:MarketCategory|null){
  return useMemo(()=>{
    const deadlines=new Map<string,number>()
    if(market)for(const fact of market.ordered){
      if(fact.category!==category)continue
      const end=listingEnd(fact,market.now)
      if(end!==undefined)deadlines.set(fact.key,end)
    }
    return deadlines
  },[market,category])
}

export function MarketCountdown({end,now,badge=false}:{end?:number;now?:number;badge?:boolean}){
  const {language,t}=useLanguage()
  if(!end||!now||end<=now)return null
  const seconds=end-now
  const units=(value:number,unit:string)=>{
    const style=language==="ja"?"short":"narrow"
    const formatted=new Intl.NumberFormat(language,{style:"unit",unit,unitDisplay:style}).format(value)
    return language==="ru"?formatted.replace(/\s+/g,""):formatted
  }
  const minutes=Math.floor(seconds/60)
  const parts=[Math.floor(minutes/1440),Math.floor(minutes/60)%24,minutes%60]
  const text=minutes===0?units(seconds,"second"):parts.flatMap((n,i)=>n?[units(n,["day","hour","minute"][i])]:[]).join(" ")
  const label=t("{time} left","剩余 {time}").replace("{time}",text)
  if(badge){
    const i=parts.findIndex(n=>n>0)
    const brief=i<0?units(seconds,"second"):units(parts[i],["day","hour","minute"][i])
    return <time dateTime={new Date(end*1000).toISOString()} title={label} aria-label={label}>{brief}</time>
  }
  const compact=text.replace(/\s+/g,"").replace("小时","时").replace("小時","時").replace("分钟","分").replace("分鐘","分")
  return <time className="listing-left" lang={language} aria-label={label} dateTime={new Date(end*1000).toISOString()}>
    <span>{label}</span><small>{compact}</small>
  </time>
}
