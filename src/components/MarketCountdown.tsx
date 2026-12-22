import {createContext,memo,useContext,useLayoutEffect,useMemo,useRef,useSyncExternalStore} from "react"
import {listingEnd,type MarketSnapshot,type MarketCategory} from "../lib/market-filters"
import {useLanguage} from "../lib/useLanguage"
import {clockFor} from "../lib/market-clock"
import {remainingSeconds,timeParts,timeText,validEnd,visibleSeconds} from "../lib/market-time"
import {usernameCopy,usernameDaySuffix} from "../lib/username-copy"
import "./market-countdown.css"

export const MarketTime=createContext(clockFor())
const idle=()=>()=>{}

// Snapshots are primitive display values. React skips unchanged rows and cards.
export function useMarketValue<T extends string|number|boolean>(select:(now:number)=>T,enabled=true){
  const clock=useContext(MarketTime)
  return useSyncExternalStore(enabled?clock.subscribe:idle,()=>select(clock.sample()))
}

// Re-render the parent only when a deadline actually passes. A new response
// can replace or extend deadlines independently of the display clock.
export function useDeadlineNow(ends:readonly (number|null|undefined)[]){
  const clock=useContext(MarketTime)
  const current=clock.read()
  useMarketValue(now=>ends.reduce<number>((last,end)=>validEnd(end)&&end<=now?Math.max(last,end):last,0),
    ends.some(end=>validEnd(end)&&end>current))
  return current
}

export function useMarketClock(source?:MarketSnapshot){
  const clock=clockFor(source)
  const deadlines=useMemo(()=>source?.ordered.flatMap(row=>{
    const end=listingEnd(row,source.now)
    return end===undefined?[]:[end]
  }).sort((a,b)=>a-b)??[],[source])
  const pending=deadlines.length&&deadlines[deadlines.length-1]>clock.read()
  const latest=useSyncExternalStore(pending?clock.subscribe:idle,()=>{
    const now=clock.sample()
    let lo=0,hi=deadlines.length
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(deadlines[mid]<=now)lo=mid+1
      else hi=mid
    }
    return deadlines[lo-1]??source?.now
  })
  return useMemo(()=>source&&latest!==undefined?{...source,now:latest}:undefined,[source,latest])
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

export const MarketCountdown=memo(function MarketCountdown({end,badge=false}:{end?:number;badge?:boolean}){
  const {language,t}=useLanguage()
  const seconds=useMarketValue(now=>visibleSeconds(remainingSeconds(end,now),badge),validEnd(end))
  if(!seconds||!end)return null
  const text=timeText(seconds,language,badge)
  const label=t("{time} left","剩余 {time}").replace("{time}",text)
  const dateTime=new Date(end*1000).toISOString()
  if(badge)return <time className="gift-time" dir="auto" lang={language} aria-label={label} dateTime={dateTime}>{text}</time>
  return <time className="listing-left" lang={language} aria-label={label} dateTime={dateTime}>
    <span>{label}</span>
  </time>
})

export const MarketCounter=memo(function MarketCounter({end}:{end?:number}){
  const seconds=useMarketValue(now=>remainingSeconds(end,now),validEnd(end))
  return seconds>0?<Clock key={end} seconds={seconds}/>:null
})

// The clock supplies absolute samples. Only consecutive ticks may roll.
function useDigitReels(seconds:number){
  const reel=useRef<HTMLElement>(null)
  const previous=useRef<{seconds:number;values:string[]}|null>(null)
  useLayoutEffect(()=>{
    const el=reel.current!
    const reduced=matchMedia("(prefers-reduced-motion: reduce)")
    const reset=()=>{
      el.querySelectorAll("[data-prev-val]").forEach(track=>track.removeAttribute("data-prev-val"))
    }
    // Initial pageshow follows the first render. Only suspend a real departure.
    const suspend=()=>{
      previous.current=null
      reset()
    }
    reduced.addEventListener("change",reset)
    document.addEventListener("visibilitychange",reset)
    window.addEventListener("pagehide",suspend)
    return ()=>{
      reduced.removeEventListener("change",reset)
      document.removeEventListener("visibilitychange",reset)
      window.removeEventListener("pagehide",suspend)
    }
  },[])
  useLayoutEffect(()=>{
    // Count from the right so losing a leading day digit never shifts the clock.
    const tracks=Array.from(reel.current!.querySelectorAll<HTMLElement>(".ud-track")).reverse()
    const values=tracks.map(track=>track.textContent!)
    const old=previous.current
    previous.current={seconds,values}
    if(!old||old.seconds!==seconds+1||document.hidden||matchMedia("(prefers-reduced-motion: reduce)").matches){
      for(const track of tracks)delete track.dataset.prevVal
      return
    }
    tracks.forEach((track,i)=>{
      if(old.values[i]!==values[i])track.dataset.prevVal=old.values[i]
    })
  },[seconds])
  return reel
}

function Clock({seconds}:{seconds:number}){
  const {language}=useLanguage()
  const t=usernameCopy(language)
  const reel=useDigitReels(seconds)
  const [days,h,m,s]=timeParts(seconds)
  const unit=usernameDaySuffix(language,days)
  const part=(n:number)=>String(n).padStart(2,"0")
  const hours=part(h),minutes=part(m),secs=part(s)
  // Keep each slot stable and restart only the track whose value changed.
  const digits=(value:string)=>Array.from(value,(digit,i)=>
    <span className="ud-digit" key={value.length-i}><span className="ud-track" key={digit}>{digit}</span></span>)
  const label=t("left")+" "+days+unit+" "+hours+":"+minutes+":"+secs
  return <div className="ud-clock" role="timer" aria-label={label}>
    <span>{t("left")}</span>
    <bdi ref={reel} dir="ltr" aria-hidden="true">
      <b className="ud-days">{digits(String(days))}{unit}</b>
      <span>:</span><b>{digits(hours)}</b>
      <span>:</span><b>{digits(minutes)}</b>
      <span>:</span><b>{digits(secs)}</b>
    </bdi>
  </div>
}
