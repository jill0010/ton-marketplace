import {useV4DisplayRate,productAnchor,displayProductPrice} from "../hooks/useV4DisplayRate";
import type {MarketFact} from "../lib/market-filters"
import {GiftDetailMedia,giftAnimationUrl} from "./GiftDetailMedia"
import { useState } from "react"
import { Link } from "react-router-dom"
import { useLanguage } from "../lib/useLanguage"
import { formatTelegramNumber } from "../lib/formatTelegramNumber"
import {MarketCountdown} from "./MarketCountdown"
import { GramTokenMark } from "./GramTokenMark"
import { PRODUCT_TYPE_LABELS, PRODUCT_TYPE_LABELS_ZH, type Product } from "../types/product"

type ProductCardProps = { product: Product; compact?: boolean;mobileGift?:boolean;state?:MarketFact["status"];end?:number }

const TYPE_ART: Record<Product["type"], string> = {
  username: "from-sky-500/40 to-indigo-950/80",
  number: "from-emerald-400/40 to-teal-950/80",
  gift: "from-amber-400/40 to-orange-950/80",
}

export function ProductCard({ product, end, mobileGift, state, compact = false }: ProductCardProps) {
  const { language, t } = useLanguage()
  const [imageFailed, setImageFailed] = useState(false)
  const anchor=productAnchor(product),rate=useV4DisplayRate(anchor!==null),price=displayProductPrice(product,rate);
  const showImage = Boolean(product.imageUrl) && !imageFailed
  const typeLabel = language === "en" ? PRODUCT_TYPE_LABELS[product.type] : PRODUCT_TYPE_LABELS_ZH[product.type]

  const sold=state==="sold"||product.status==="sold"
  const unavailable=state==="display"
  const auction=state==="auction"||product.listingMode==="auction"
  const giftState=sold?t("Sold","已售出"):unavailable?t("Unavailable","暂不可购买"):
    auction?t("On auction","拍卖中"):t("For sale","出售中")

  const match=product.type==="gift"?product.title.match(/^(.*?)\s*#(\d{1,12})\s*$/):null
  const name=match?.[1]||product.title
  const serial=match?.[2]
  const timed=product.type==="gift"&&!sold&&!unavailable&&end!==undefined
  const corners=(serial||timed)&&<div className="gift-corners" dir="ltr">
    {serial&&<span>#{serial}</span>}
    {timed&&<MarketCountdown end={end} badge/>}
  </div>

  if(mobileGift&&product.type==="gift"){
    const animation=giftAnimationUrl(product)
    const slug=animation?.match(/\/gift\/([a-z0-9_-]+)-(\d+)\.lottie\.json$/i)
    const stem=name.replace(/[^a-z0-9]/gi,"").toLowerCase()
    const exact=animation&&slug&&serial&&slug[1]===stem&&Number(slug[2])===Number(serial)
    return <Link to={"/product/"+product.id} className="gift-tile" data-status={sold?"sold":unavailable?"unavailable":auction?"auction":"sale"}
      aria-label={[product.title,price===null?t("Rate unavailable","汇率暂不可用"):price+" GRAM",giftState].join(" · ")}>
      <div className="gift-square">
        {exact?<GiftDetailMedia key={animation} animationUrl={animation} title={name} tile/>:<span className="gift-name">{name}</span>}
        {corners}
      </div>
      <div className="gift-foot">
        <span dir="ltr" className="gift-price"><GramTokenMark className="h-3 w-3"/>
          {price===null?t("Rate unavailable","汇率暂不可用"):<span>{price}<span className="sr-only"> GRAM</span></span>}
        </span>
        <span className="gift-state">{giftState}</span>
      </div>
    </Link>
  }
  return (
    <Link to={`/product/${product.id}`} aria-label={t("View product details", "查看商品详情") + ": " + product.title} className="group block min-w-0 cursor-pointer overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] transition hover:border-white/30 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
      <div className={`relative aspect-square overflow-hidden bg-gradient-to-br ${TYPE_ART[product.type]}`}>
        {showImage && <img src={product.imageUrl!} alt={product.title} loading="lazy" onError={() => setImageFailed(true)} className="absolute inset-0 h-full w-full object-contain" />}
        {corners}
      </div>
      <div className={compact ? "p-3" : "p-4"}>
        {!compact && <p className="text-xs tracking-wider text-zinc-500">{typeLabel}</p>}
        <h2 className={compact ? "truncate text-base font-semibold text-white" : "mt-1 truncate text-lg font-medium text-white"}>{product.type === "number" ? formatTelegramNumber(product.title) : name}</h2>
        {product.type !== "gift" && <p className={compact ? "mt-1 line-clamp-1 text-xs text-zinc-400" : "mt-1 line-clamp-2 text-sm text-zinc-400"}>{product.subtitle || (product.deliveryMode === "manual" ? t("Manual delivery by seller", "管理员人工交付") : "")}</p>}
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className={`flex items-center gap-2 ${compact ? "text-sm" : "text-lg"} font-semibold text-emerald-300`}><GramTokenMark className="h-5 w-5" /><span>{price===null?t("Rate unavailable","汇率暂不可用"):price+" GRAM"}</span></p>
          <span className={`shrink-0 rounded-xl px-4 py-2 text-sm font-extrabold tracking-wide transition active:scale-[0.98] ${product.type === "gift" ? "bg-[#25443d] text-[#42ef91] hover:bg-[#2d5148]" : "bg-sky-500 text-white shadow-lg shadow-sky-950/20 hover:bg-sky-400"}`}>
            {product.type === "gift" ? (sold||unavailable||auction?giftState:t("Sell", "出售")) : t("Details", "详情")}
          </span>
        </div>
        {end&&product.type!=="gift"&&!sold&&!unavailable&&<div className="mt-2 text-xs font-semibold text-emerald-300">
          {giftState}
          <MarketCountdown end={end}/>
        </div>}
      </div>
    </Link>
  )
}
