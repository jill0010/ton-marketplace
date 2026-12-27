import {usernameCopy} from "../lib/username-copy"
import {validEnd} from "../lib/market-time"
import {MarketCounter,useDeadlineNow} from "./MarketCountdown"
import {useLanguage} from "../lib/useLanguage"
import {gram,label,titleFor,type DisplayItem} from "../lib/unified-storefront"
import {CollectibleDetail,type CollectibleView} from "./UsernameDetail"
import {OffchainMarketFrame} from "./OffchainMarketFrame"

// Public snapshot only. Reuse the original page rather than reimplementing its grid.
export function W08AssetDetail({item,back,review,canReview,share,copied=false,handle,collectible,end}:{
  item:DisplayItem;back:()=>void;review:()=>void;canReview:boolean
  end?:number;collectible?:CollectibleView
  share?:()=>void;copied?:boolean;handle?:string
}){
  const {language,t}=useLanguage()
  const {row,nano,anchor}=item
  const now=useDeadlineNow([end])
  const ended=validEnd(end)&&end<=now
  const unavailableTime=end!==undefined&&(!validEnd(end)||ended)
  if((row.kind==="username"||row.kind==="phone_number")&&collectible&&
      collectible.productId===row.productId&&collectible.version===row.version)
    return <CollectibleDetail view={collectible} kind={row.kind} handle={titleFor(row).replace(/^@/,"")} back={back}/>
  const type=row.kind==="group"?t("Public group","公开群组"):
    row.kind==="channel"?t("Public channel","公开频道"):label(row.kind,language.startsWith("zh"))
  const title=handle?"@"+handle:titleFor(row)
  const peer=["bot","channel","group"].includes(row.kind)
  // A category alone cannot establish trade eligibility or a pending delivery.
  const botHold=row.kind==="bot"&&(row.state!=="listed"||!canReview)
  const listed=row.state==="listed"&&!botHold&&!unavailableTime
  const data=[
    [t("Asset type","资产类型"),type],
    [row.kind==="phone_number"?t("Phone number","收藏号码"):row.kind==="gift"?t("Gift","收藏礼物"):t("Telegram username","Telegram 用户名"),title],
    ...(peer&&row.kind!=="bot"?[[row.kind==="channel"?t("Subscribers","订阅人数"):t("Members","成员数"),t("Unknown","未知")]]:[]),
    ...(peer?[[t("Asset name","资产名称"),row.title]]:[[t("Description","商品说明"),row.description]])
  ]
  return <article data-asset={row.kind}>
    <OffchainMarketFrame goBack={back} copyLink={share??(()=>{})} copied={copied}
      title={title} typeName={type} reserved={false} unavailable={!listed}
      unavailableLabel={ended?usernameCopy(language)("expired"):botHold?t("Trading not yet available","暂未开放交易"):undefined}
      amount={nano===null?t("Rate unavailable","汇率暂不可用"):gram(nano)+" GRAM"}
      pricing={anchor?t("Live price","实时价格"):t("Fixed price","固定价格")}
      verification={<span className="text-amber-200">{t("Simulated data","模拟数据")}</span>}
      fields={data.map(([key,value])=><div key={key} className="flex flex-wrap justify-between gap-2 py-2">
        <dt className="text-zinc-400">{key}</dt>
        <dd className="max-w-full break-all font-semibold text-white" dir="auto">{value}</dd>
      </div>)}
      actions={<>{listed&&end!==undefined&&<MarketCounter end={end}/>}<button type="button" data-preview disabled={!listed||nano===null||!canReview} onClick={review}
        className="min-h-11 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
        {botHold?t("Trading not yet available","暂未开放交易"):listed&&canReview?t("Review payment","预览付款确认"):t("Buy now — unavailable","立即购买 · 暂未开放")}
      </button></>}
      history={t("No verified history in this preview.","当前预览没有可供展示的本站可信成交历史。")}/>
  </article>
}
