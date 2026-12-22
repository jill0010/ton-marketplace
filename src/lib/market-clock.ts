// One scheduler per clock domain. An immutable catalogue uses the same
// monotonic anchor while navigating, filtering and mounting additional rows.
export function createMarketClock(serverNow?:number){
  const start=performance.now()
  const millis=serverNow===undefined?()=>Date.now():()=>serverNow*1000+(performance.now()-start)
  const read=()=>Math.floor(millis()/1000)
  const listeners=new Set<()=>void>()
  let timer:number|undefined
  let sample=read()
  function wake(){
    window.clearTimeout(timer)
    const ms=millis()
    sample=Math.floor(ms/1000)
    if(document.hidden||!listeners.size)return
    timer=window.setTimeout(wake,Math.ceil(1000-ms%1000))
    listeners.forEach(notify=>notify())
  }
  const suspend=()=>window.clearTimeout(timer)
  const sync=()=>{if(sample!==read())wake()}
  function subscribe(notify:()=>void){
    listeners.add(notify)
    if(listeners.size===1){
      document.addEventListener("visibilitychange",wake)
      window.addEventListener("pagehide",suspend)
      window.addEventListener("pageshow",wake)
      window.addEventListener("resize",sync)
      window.addEventListener("focus",wake)
      wake()
    }
    return ()=>{
      listeners.delete(notify)
      if(listeners.size)return
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange",wake)
      window.removeEventListener("pagehide",suspend)
      window.removeEventListener("pageshow",wake)
      window.removeEventListener("resize",sync)
      window.removeEventListener("focus",wake)
    }
  }
  return {read,subscribe,sample:()=>listeners.size?sample:read()}
}

export type MarketClock=ReturnType<typeof createMarketClock>
const nativeClock=createMarketClock()
const anchors=new WeakMap<{now:number},MarketClock>()
export function clockFor(source?:{now:number}){
  if(!source)return nativeClock
  let clock=anchors.get(source)
  if(!clock){
    clock=createMarketClock(source.now)
    anchors.set(source,clock)
  }
  return clock
}
