import { useEffect, useRef, useState } from "react"
import type { AnimationItem } from "lottie-web"
import {retryGiftPoster,type GiftProduct} from "../lib/gift-view"

const CDN = "https://nft.fragment.com/gift/"
const SLUG = /^[a-z][a-z0-9_-]{0,100}-[0-9]{1,12}$/i

// Existing manual listings have telegram_url; escrow listings often have
// a Fragment image URL or the canonical on-chain gift title instead.
export function giftAnimationUrl(product: GiftProduct): string | null {
  if (product.type !== "gift") return null
  const metadata = product.productMetadata ?? {}
  for (const candidate of [metadata.telegram_url, metadata.animated_url, product.imageUrl]) {
    if (typeof candidate !== "string") continue
    try {
      const url = new URL(candidate)
      if (url.protocol !== "https:" || url.username || url.password || url.port) continue
      const match = url.hostname === "t.me"
        ? url.pathname.match(/^\/nft\/([^/]+)\/?$/)
        : url.hostname === "nft.fragment.com"
          ? url.pathname.match(/^\/gift\/([^/.]+)(?:\.(?:lottie\.json|json|tgs|webp|(?:medium\.|small\.)?jpg|png))?$/i)
          : null
      const slug = match?.[1]
      if (slug && SLUG.test(slug)) return CDN + slug.toLowerCase() + ".lottie.json"
    } catch { /* A malformed URL must not break the listing. */ }
  }
  // Only chain-backed listings can use the indexed title as a fallback.
  if (product.deliveryMode !== "escrow") return null
  const title = product.title.match(/^([A-Za-z][A-Za-z0-9 '\u2019-]{0,100})\s+#([0-9]{1,12})$/)
  if (!title) return null
  const slug = title[1].replace(/[^A-Za-z0-9]/g, "").toLowerCase() + "-" + title[2]
  return SLUG.test(slug) ? CDN + slug + ".lottie.json" : null
}

function validVectorAnimation(data: unknown): boolean {
  if (!data || typeof data !== "object") return false
  const value = data as Record<string, unknown>
  const { w, h, fr, ip, op } = value
  if (typeof w !== "number" || typeof h !== "number" || w <= 0 || h <= 0 || w > 2048 || h > 2048 ||
      typeof fr !== "number" || fr <= 0 || fr > 120 || typeof ip !== "number" ||
      typeof op !== "number" || op <= ip || (op - ip) / fr > 20 || !Array.isArray(value.layers)) return false
  // Gift animations are vector art. Do not let an external animation load
  // remote raster assets or font files into a wallet-connected page.
  if (Array.isArray(value.assets) && value.assets.some(asset =>
    asset && typeof asset === "object" && ("p" in asset || "u" in asset)
  )) return false
  if (value.fonts) return false
  return true
}

export function GiftDetailMedia({ imageUrl, poster, animationUrl, title, replayLabel, tile=false, missingLabel }: {
  imageUrl?: string | null
  poster?:string
  animationUrl?: string
  missingLabel?:string
  title: string
  replayLabel?: string
  tile?: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const animation = useRef<AnimationItem | null>(null)
  const [ready, setReady] = useState(false)

  const [failedImage,setFailedImage]=useState(false)
  useEffect(() => {
    const host = container.current
    if (!host) return
    let disposed = false
    const abort = new AbortController()
    let item: AnimationItem | null = null
    let timeout:number|undefined
    setReady(false)
    setFailedImage(false)
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)")
    const pause=()=>{if(document.hidden)animation.current?.pause()}
    const reduce=()=>{if(motion.matches)animation.current?.goToAndStop(0,true)}
    const resize=new ResizeObserver(()=>animation.current?.resize())
    resize.observe(host)
    motion.addEventListener("change",reduce)
    document.addEventListener("visibilitychange",pause)

    async function load() {
      if(disposed)return
      timeout=window.setTimeout(()=>abort.abort(),12000)
      try {
        if(!animationUrl)return
        const response = await fetch(animationUrl, {
          signal: abort.signal,
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
        })
        if (!response.ok) return
        const raw = await response.text()
        if (raw.length > 4_000_000) return
        const data: unknown = JSON.parse(raw)
        if (!validVectorAnimation(data) || disposed || abort.signal.aborted || !host) return
        // The light renderer does not include Lottie expression execution.
        const { default: lottie } = await import("lottie-web/build/player/lottie_light")
        if (disposed || abort.signal.aborted) return
        item = lottie.loadAnimation({
          container: host,
          renderer: "svg",
          animationData: data,
          autoplay: false,
          loop: false,
          rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
        })
        animation.current = item
        const failed = () => {
          if(disposed)return
          setReady(false)
          animation.current=null
          item?.destroy()
          item=null
        }
        item.addEventListener("data_failed", failed)
        item.addEventListener("error", failed)
        item.addEventListener("DOMLoaded", () => {
          if (disposed || animation.current !== item) return
          setReady(true)
          if (!motion.matches&&!document.hidden) item?.goToAndPlay(0, true)
        })
      } catch { /* Keep the existing static preview on any failure. */ }
      finally { window.clearTimeout(timeout) }
    }
    // A list may contain hundreds of gifts. Load only tiles near the viewport.
    const observer=tile&&typeof IntersectionObserver!=="undefined"?new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){
        observer?.disconnect()
        void load()
      }
    }):null
    if(observer)observer.observe(host)
    else void load()

    return () => {
      resize.disconnect()
      motion.removeEventListener("change",reduce)
      document.removeEventListener("visibilitychange",pause)
      observer?.disconnect()
      disposed = true
      abort.abort()
      window.clearTimeout(timeout)
      item?.destroy()
      animation.current = null
    }
  }, [animationUrl,tile,imageUrl,poster])

  if(tile)return <>
    {!ready&&<span className="gift-name">{title}</span>}
    <div ref={container} aria-hidden="true" className="absolute inset-0" style={{visibility:ready?"visible":"hidden"}}/>
  </>

  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
      {!ready&&(!imageUrl||failedImage)&&missingLabel&&<span>{missingLabel}</span>}
      {imageUrl && (
        <img key={imageUrl} src={imageUrl} alt={title}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ visibility: ready ? "hidden" : "visible" }}
          onError={event => { if(!retryGiftPoster(event.currentTarget,poster))setFailedImage(true) }}
          hidden={failedImage} />
      )}
      <div ref={container} aria-hidden="true" className="absolute inset-0 h-full w-full"
        style={{ visibility: ready ? "visible" : "hidden" }} />
      {ready && (
        <button type="button" aria-label={replayLabel} title={replayLabel}
          className="absolute inset-0 cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-sky-400"
          onClick={() => animation.current?.goToAndPlay(0, true)} />
      )}
    </div>
  )
}
