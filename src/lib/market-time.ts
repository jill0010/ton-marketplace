import type {Language} from "./language-context"

export function validEnd(end:unknown):end is number{
  return typeof end==="number"&&Number.isSafeInteger(end)&&end>0&&end<=253402300799
}

// Epoch seconds. Eligibility is checked independently against the listing state.
export function remainingSeconds(end:unknown,now:number){
  if(!validEnd(end)||!Number.isFinite(now)||now<=0)return 0
  return Math.max(0,Math.floor(end-now))
}

export function timeParts(seconds:number){
  const n=Number.isFinite(seconds)?Math.max(0,Math.floor(seconds)):0
  return [Math.floor(n/86400),Math.floor(n/3600)%24,Math.floor(n/60)%60,n%60] as const
}

// A stable subscription key avoids formatting unchanged labels on every tick.
export function visibleSeconds(seconds:number,tiny=false){
  const grain=seconds>=86400?(tiny?86400:3600):
    tiny&&seconds>=3600?3600:seconds>=60?60:1
  return seconds-seconds%grain
}

const units=["day","hour","minute","second"] as const
const formatters=new Map<string,Intl.NumberFormat>()
function unitText(language:Language,index:number,value:number){
  const unit=units[index]
  const key=language+unit
  let formatter=formatters.get(key)
  if(!formatter){
    formatter=new Intl.NumberFormat(language,{style:"unit",unit,unitDisplay:"long",useGrouping:false})
    formatters.set(key,formatter)
  }
  return formatter.format(value)
}

// Keep a zero in the adjacent slot. A minute never includes trailing seconds.
export function timeText(seconds:number,language:Language,tiny=false){
  const parts=timeParts(seconds)
  const first=parts[0]?0:parts[1]?1:parts[2]?2:3
  const main=unitText(language,first,parts[first])
  if(tiny||first>=2)return main
  return main+" "+unitText(language,first+1,parts[first+1])
}
