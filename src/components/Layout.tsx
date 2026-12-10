import { Link, Outlet, useLocation } from "react-router-dom"
import { useCallback, useEffect, useId, useRef } from "react"
import { AdsDisplayProvider, AdRail, OfficialNotice, useAdsDisplayAvailable } from "./AdsDisplay"
import { ConnectTonButton } from "./ConnectTonButton"
import { ConnectTelegramButton } from "./ConnectTelegramButton"
import { useLanguage } from "../lib/useLanguage"


const upperLogo = "M12 30 L31 11 H94 L77 28 H32 L12 48Z"
const lowerLogo = "M12 58 L32 38 H77 L60 55 H32 V76 L12 96Z"
const morphSource = [upperLogo, "M12 58 L32 38 H77 L60 55 H32 Z", "M12 58 L32 55 V76 L12 96Z"]
const morphTarget = [
  "m262.096 209.429 126.696-55.849c4.282-1.921 2.911-9.325-1.782-9.325h-259.704c-4.693 0-6.064 7.404-1.782 9.325l126.696 55.849c3.141 1.409 6.735 1.409 9.876 0z",
  "m266.752 234.78.248 126.934c.133 8.553 8.65 10.1 13.534 2.979l117.783-182.483c3.333-5.48-1.955-11.717-9.73-8.041l-117.362 52.885c-3.693 1.845-4.473 3.929-4.473 7.726z",
  "m247.126 234.78-.248 126.934c-.133 8.553-8.65 10.1-13.534 2.979l-102.883-159.399-2.207-3.419-1.874-2.904-.055-.085-10.764-16.676c-3.333-5.48 1.955-11.717 9.73-8.041l117.362 52.885c.22.11.43.221.63.333 1.506.844 2.45 1.752 3.025 2.861.63 1.214.818 2.666.818 4.532z",
]
type LogoPoint = [number, number]
const logoDuration = 1200
const logoIntroDuration = 2400
const logoMorphDuration = 2400
const logoMotion = "(prefers-reduced-motion: reduce)"
const logoSequence = [6,1,2,3,5,0,7,4] as const
let logoIntroPlayed = false

function sampleLogoPath(p: SVGPathElement, normalize: boolean): LogoPoint[] {
  const length = p.getTotalLength()
  return Array.from({length:128}, (_, i): LogoPoint => {
    const q = p.getPointAtLength(i * length / 128)
    return normalize ? [(q.x - 256) * .29 + 50, (q.y - 256) * .29 + 50] : [q.x,q.y]
  })
}
function alignLogoPoints(a: LogoPoint[], b: LogoPoint[]) {
  let best = Infinity, out = b
  for (const c of [b, [...b].reverse()]) for(let s=0;s<a.length;s++){
    let cost=0
    for(let i=0;i<a.length;i++){
      const v=c[(i+s)%a.length]
      cost+=(a[i][0]-v[0])**2+(a[i][1]-v[1])**2
    }
    if(cost<best){best=cost;out=c.map((_,i)=>c[(i+s)%a.length])}
  }
  return out
}
function interpolateLogoPath(a: LogoPoint[], b: LogoPoint[], t: number) {
  return a.map((v,i)=>(i?"L":"M")+(v[0]+(b[i][0]-v[0])*t).toFixed(3)+" "+(v[1]+(b[i][1]-v[1])*t).toFixed(3)).join(" ")+"Z"
}

function AnimatedBrand() {
  const id = useId()
  const svg = useRef<SVGSVGElement>(null)
  const nextAnimation = useRef(0)
  const busy = useRef(false)
  const cleanup = useRef<(() => void) | null>(null)
  const play = useCallback((n: number, duration = logoDuration): boolean => {
    const root=svg.current
    if(!root||busy.current||window.matchMedia(logoMotion).matches||!root.animate)return false
    const q=(name:string)=>root.querySelector<SVGElement>('[data-logo="'+name+'"]')
    const base=q("base"),u=q("upper"),l=q("lower"),outline=q("outline"),light=q("light"),beam=q("beam"),morph=q("morph"),exact=q("exact")
    if(!base||!u||!l||!outline||!light||!beam||!morph||!exact)return false
    busy.current=true
    const animations: Animation[]=[]
    let raf=0
    let timer: ReturnType<typeof setTimeout> | undefined
    const reset=()=>{
      if(timer!==undefined)clearTimeout(timer)
      cancelAnimationFrame(raf)
      animations.forEach(a=>a.cancel())
      base.style.display=""
      for(const e of [outline,light,morph,exact])e.style.display="none"
      busy.current=false
      cleanup.current=null
    }
    cleanup.current=reset
    const a=(el:Element,frames:Keyframe[])=>{animations.push(el.animate(frames,{duration,easing:"cubic-bezier(.42,0,.25,1)"}))}
    try {
      if(n===0){
        a(u,[{transform:"none"},{transform:"translate(16px,-16px) rotate(-22deg)",offset:.45},{transform:"none"}])
        a(l,[{transform:"none"},{transform:"translate(-16px,16px) rotate(22deg)",offset:.45},{transform:"none"}])
      }
      if(n===1)a(root,[{transform:"scaleX(1)"},{transform:"scaleX(-1)",offset:.5},{transform:"scaleX(1)"}])
      if(n===2){
        a(u,[{transform:"none"},{transform:"translateY(-9px) rotate(180deg)"},{transform:"rotate(360deg)"}])
        a(l,[{transform:"none"},{transform:"translateY(9px) rotate(-180deg)"},{transform:"rotate(-360deg)"}])
      }
      if(n===3){
        outline.style.display=""
        a(base,[{opacity:1},{opacity:0,offset:.16},{opacity:0,offset:.66},{opacity:1,offset:.92},{opacity:1}])
        Array.from(outline.children).forEach((e,i)=>a(e,[{strokeDasharray:"1 1",strokeDashoffset:1,opacity:0},{strokeDasharray:"1 1",strokeDashoffset:1,opacity:0,offset:.10+i*.06},{strokeDasharray:"1 1",strokeDashoffset:.98,opacity:1,offset:.18+i*.06},{strokeDasharray:"1 1",strokeDashoffset:0,opacity:1,offset:.60+i*.06},{strokeDasharray:"1 1",strokeDashoffset:0,opacity:1,offset:.76},{strokeDasharray:"1 1",strokeDashoffset:0,opacity:0,offset:.95},{opacity:0}]))
      }
      if(n===4){
        light.style.display=""
        a(base,[{fill:"#fff"},{fill:"#89939e",offset:.2},{fill:"#89939e",offset:.8},{fill:"#fff"}])
        a(beam,[{transform:"translateX(0px) rotate(35deg)"},{transform:"translateX(180px) rotate(35deg)"}])
      }
      if(n===5){
        a(u,[{transform:"none"},{transform:"translate(17px,-11px)",offset:.22},{transform:"translate(0px,24px)",offset:.5},{transform:"translate(-12px,-5px)",offset:.75},{transform:"none"}])
        a(l,[{transform:"none"},{transform:"translate(-17px,11px)",offset:.22},{transform:"translate(0px,-24px)",offset:.5},{transform:"translate(12px,5px)",offset:.75},{transform:"none"}])
      }
      if(n===6){
        const samples=Array.from(root.querySelectorAll<SVGPathElement>("[data-logo-sample]"))
        const starts=samples.slice(0,3).map(p=>sampleLogoPath(p,false))
        const ends=samples.slice(3).map(p=>sampleLogoPath(p,true))
        const dest=starts.map((p,i)=>alignLogoPoints(p,ends[i]))
        const paths=Array.from(morph.children)
        const start=performance.now()
        const tick=(now:number)=>{
          const t=Math.min(1,(now-start)/duration)
          let p=t<.36?t/.36:t>.64?(1-t)/.36:1
          p=Math.max(0,Math.min(1,p));p=p*p*(3-2*p)
          base.style.display=p<.001?"":"none"
          morph.style.display=p>=.001&&p<.999?"":"none"
          exact.style.display=p>=.999?"":"none"
          if(p>=.001&&p<.999)paths.forEach((el,i)=>el.setAttribute("d",interpolateLogoPath(starts[i],dest[i],p)))
          if(t<1&&busy.current)raf=requestAnimationFrame(tick)
        }
        raf=requestAnimationFrame(tick)
      }
      if(n===7){
        for(const el of [u,l]){
          const box=(el as SVGGraphicsElement).getBBox(),x=box.x+box.width/2-50,y=box.y+box.height/2-50
          a(el,Array.from({length:61},(_,i)=>{
            const t=i/60,angle=2*Math.PI*t,c=Math.cos(angle),s=Math.sin(angle),r=1+.24*Math.sin(Math.PI*t)
            return {transform:"translate("+(r*(x*c-y*s)-x).toFixed(4)+"px,"+(r*(x*s+y*c)-y).toFixed(4)+"px)",offset:t}
          }))
        }
      }
      timer=setTimeout(reset,duration)
      return true
    } catch { reset(); return false }
  },[])
  useEffect(()=>{
    const motion=window.matchMedia(logoMotion)
    const changed=()=>{if(motion.matches)cleanup.current?.()}
    motion.addEventListener("change",changed)
    const intro=requestAnimationFrame(()=>{
      if(!logoIntroPlayed && play(logoSequence[0], logoIntroDuration)) logoIntroPlayed=true
    })
    return ()=>{cancelAnimationFrame(intro);motion.removeEventListener("change",changed);cleanup.current?.()}
  },[play])
  function playNext(fromClick = false) {
    if(window.matchMedia(logoMotion).matches)return
    // Hover never interrupts an animation. An explicit click advances immediately.
    if(fromClick && busy.current)cleanup.current?.()
    const n=logoSequence[nextAnimation.current]
    if(play(n, n===logoSequence[0]?logoMorphDuration:logoDuration)){
      nextAnimation.current=(nextAnimation.current+1)%logoSequence.length
    }
  }
  const partStyle={transformBox:"fill-box",transformOrigin:"center"} as const
  return (
    <Link to="/" aria-label="FREEGMENT" translate="no" className="inline-flex shrink-0 items-center gap-1.5 text-white no-underline" onPointerEnter={e=>{if(e.pointerType==="mouse")playNext()}} onClick={e=>{if(e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey)playNext(true)}}>
      <svg ref={svg} aria-hidden="true" width="28" height="28" viewBox="0 0 100 100" style={{overflow:"visible",flexShrink:0,transformOrigin:"center"}}>
        <defs>
          <linearGradient id={id+"-shine"} x1="0%" x2="100%" y1="0%" y2="0%"><stop offset="0" stopColor="white" stopOpacity="0"/><stop offset=".5" stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/></linearGradient>
          <clipPath id={id+"-clip"}><path d={upperLogo}/><path d={lowerLogo}/></clipPath>
        </defs>
        <g data-logo="base" fill="white">
          <path data-logo="upper" d={upperLogo} style={partStyle}/><path data-logo="lower" d={lowerLogo} style={partStyle}/>
        </g>
        <g data-logo="outline" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="butt" strokeLinejoin="round" style={{display:"none"}}>
          <path pathLength="1" d={upperLogo}/><path pathLength="1" d={lowerLogo}/>
        </g>
        <g data-logo="morph" fill="white" style={{display:"none"}}><path/><path/><path/></g>
        <g data-logo="exact" fill="white" transform="translate(50 50) scale(.29) translate(-256 -256)" style={{display:"none"}}>{morphTarget.map(d=><path key={d} d={d}/>)}</g>
        <g data-logo="light" clipPath={"url(#"+id+"-clip)"} style={{display:"none"}}><rect data-logo="beam" x="-40" y="-80" width="35" height="260" fill={"url(#"+id+"-shine)"} transform="rotate(35 50 50)" style={partStyle}/></g>
        <g visibility="hidden" pointerEvents="none">{[...morphSource,...morphTarget].map((d,i)=><path key={i} data-logo-sample="" d={d}/>)}</g>
      </svg>
      <svg aria-hidden="true" width="116" height="28" viewBox="0 0 116 28" style={{flexShrink:0,overflow:"visible"}}>
        <text x="0" y="24" fill="currentColor" fontFamily="Arial, Helvetica, sans-serif" fontSize="30" fontWeight="700" textLength="116" lengthAdjust="spacingAndGlyphs">FREEGMENT</text>
      </svg>
    </Link>
  )
}

export function Layout() { return <AdsDisplayProvider><MarketLayout /></AdsDisplayProvider> }

function MarketLayout() {
  const { language, setLanguage, t } = useLanguage()
  const {pathname}=useLocation()
  const adsAvailable=useAdsDisplayAvailable()
  const header=useRef<HTMLElement>(null)
  useEffect(()=>{const el=header.current;if(!el)return;const observer=new ResizeObserver(()=>document.documentElement.style.setProperty("--market-header-offset",(el.offsetHeight+12)+"px"));observer.observe(el);return()=>{observer.disconnect();document.documentElement.style.removeProperty("--market-header-offset")}},[])

  return (
    <div className="flex min-h-svh flex-col bg-[#0b0d12] text-zinc-100">
      <header ref={header} className="sticky top-0 z-40 border-b border-white/10 bg-[#212930]">
        <div className="mx-auto grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-2 min-[1100px]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <AnimatedBrand />

          <nav aria-label="Marketplace services" className="col-span-2 row-start-2 flex items-center justify-center gap-4 min-[1100px]:col-span-1 min-[1100px]:col-start-2 min-[1100px]:row-start-1">
            <Link to="/premium" className={`whitespace-nowrap px-2 py-1 text-sm font-medium hover:text-sky-300 ${pathname.startsWith("/premium")?"text-sky-300":""}`}>Premium</Link>
            <Link to="/ads" className={`whitespace-nowrap px-2 py-1 text-sm font-medium hover:text-sky-300 ${pathname==="/ads"?"text-sky-300":""}`}>Ads</Link>
          </nav>
          <nav aria-label="Account and language" className="col-start-2 row-start-1 flex min-w-0 flex-wrap items-center justify-end gap-2 min-[1100px]:col-start-3">
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value as typeof language)}
              aria-label="Select language"
              className="h-9 max-w-full appearance-none rounded-lg border border-white/20 bg-[#151923] px-3 text-center [text-align-last:center] [&>option]:text-center text-sm font-medium text-zinc-100 outline-none transition-colors hover:border-white/35 hover:bg-[#1b2230] focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
            >
              <option value="en">English</option>
              <option value="ru">Русский</option>
              <option value="ja">日本語</option>
              <option value="fr">Français</option>
              <option value="es">Español</option>
              <option value="zh">简体中文</option>
              <option value="zh-TW">繁體中文</option>
              <option value="ar">العربية</option>
            </select>
            <ConnectTelegramButton />

            <div className="flex items-center">
              <ConnectTonButton />
            </div>
          </nav>
        </div>
      </header>

      <OfficialNotice/>
      <div className="mx-auto w-full flex-1 px-4 py-8">
        {pathname==="/"&&adsAvailable?<div className="mx-auto grid w-full min-w-0 grid-cols-[minmax(0,1fr)] gap-4 min-[1200px]:grid-cols-[minmax(160px,1fr)_minmax(0,1152px)_minmax(160px,1fr)]"><div className="hidden min-w-0 min-[1200px]:block"><AdRail side="L"/></div><main className="mx-auto w-full min-w-0 max-w-6xl"><Outlet/></main><div className="hidden min-w-0 min-[1200px]:block"><AdRail side="R"/></div></div>:<main className="mx-auto w-full max-w-6xl"><Outlet/></main>}
      </div>

      <footer className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-6 text-xs text-zinc-500">
          {t(
            "Marketplace preview: search and filtering are available. Wallet payments are not enabled yet.",
            "商城演示阶段：支持搜索与筛选，钱包支付暂未启用。"
          )}
        </p>
      </footer>
    </div>
  )
}
