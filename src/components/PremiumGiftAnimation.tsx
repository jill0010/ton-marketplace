import "./PremiumGiftAnimation.css"

type PremiumPlanId = "quarter" | "half-year" | "year"

const giftFrames: Record<PremiumPlanId, string> = {
  quarter: "/premium-gifts/quarter.png",
  "half-year": "/premium-gifts/half-year.png",
  year: "/premium-gifts/year.png",
}

// The supplied canvas captures are still frames, not original animation timelines.
// CSS gives each gift a gentle entrance and idle motion without third-party scripts.
export function PremiumGiftAnimation({ planId }: { planId: PremiumPlanId }) {
  return (
    <div key={planId} className="premium-gift-animation" aria-hidden="true">
      <img
        src={giftFrames[planId]}
        width={144}
        height={144}
        alt=""
        draggable={false}
        className="premium-gift-animation__frame"
      />
    </div>
  )
}
