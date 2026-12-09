import { useEffect, useRef, useState } from "react"
import type { AnimationItem } from "lottie-web"
import "./PremiumGiftAnimation.css"

type PremiumPlanId = "quarter" | "half-year" | "year"

const gifts: Record<PremiumPlanId, { frame: string; animation: string }> = {
  quarter: { frame: "/premium-gifts/quarter.png", animation: "/premium-gifts/gift3.tgs" },
  "half-year": { frame: "/premium-gifts/half-year.png", animation: "/premium-gifts/gift6.tgs" },
  year: { frame: "/premium-gifts/year.png", animation: "/premium-gifts/gift12.tgs" },
}

function GiftPlayer({ planId }: { planId: PremiumPlanId }) {
  const target = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const gift = gifts[planId]

  useEffect(() => {
    const controller = new AbortController()
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)")
    let generation = 0
    let player: AnimationItem | null = null
    let request: AbortController | null = null
    function stop() {
      generation++
      request?.abort()
      request = null
      player?.destroy()
      player = null
    }
    async function start() {
      stop()
      setReady(false)
      if (motion.matches || controller.signal.aborted || typeof DecompressionStream === "undefined") return
      const current = generation
      const fetchController = new AbortController()
      request = fetchController
      const active = () => !controller.signal.aborted && current === generation
      try {
        const [response, { default: lottie }] = await Promise.all([
          fetch(gift.animation, { signal: fetchController.signal, cache: "force-cache" }),
          import("lottie-web"),
        ])
        if (!response.ok || !response.body) throw new Error("Gift asset unavailable")
        const data = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json()
        if (!active() || !target.current) return
        if (!data || !Array.isArray(data.layers) || !Number.isFinite(data.fr) || data.fr <= 0 ||
            !Number.isFinite(data.ip) || !Number.isFinite(data.op) || data.op <= data.ip) {
          throw new Error("Invalid gift timeline")
        }
        // Lottie 5.13 supports runExpressions at runtime, but its published SVGRendererConfig omits it.
        // A structurally typed variable preserves the runtime option without an unsafe cast.
        const rendererSettings = { preserveAspectRatio: "xMidYMid meet", runExpressions: false }
        const instance = lottie.loadAnimation({
          container: target.current,
          renderer: "svg",
          loop: true,
          autoplay: false,
          animationData: data,
          rendererSettings,
        })
        player = instance
        const loaded = () => {
          if (!active() || player !== instance) return
          instance.play()
          setReady(true)
        }
        instance.addEventListener("DOMLoaded", loaded)
        instance.addEventListener("data_failed", () => {
          if (active()) {
            stop()
            setReady(false)
          }
        })
      } catch {
        if (active()) {
          stop()
          setReady(false)
        }
      }
    }
    void start()
    const motionChange = () => { void start() }
    motion.addEventListener("change", motionChange)
    return () => {
      controller.abort()
      motion.removeEventListener("change", motionChange)
      stop()
    }
  }, [gift.animation])

  return (
    <div className="premium-gift-animation" aria-hidden="true">
      {!ready && <img src={gift.frame} width={144} height={144} alt="" draggable={false} className="premium-gift-animation__frame" />}
      <div ref={target} className="premium-gift-animation__player" style={{ visibility: ready ? "visible" : "hidden" }} />
    </div>
  )
}

export function PremiumGiftAnimation({ planId }: { planId: PremiumPlanId }) {
  return <GiftPlayer key={planId} planId={planId} />
}
