import type {ReactNode} from "react"
import {GramTokenMark} from "./GramTokenMark"
import {gram,label,titleFor,type DisplayItem} from "../lib/unified-storefront"
import "./w08-asset-detail.css"

// Isolated rendering of the OffchainMarketPage frame. Keep the header, price,
// action, asset information and history slots. Never import live listing hooks.
export function W08AssetDetail({item,zh,back,review,canReview,failed,favorite}:{
  item:DisplayItem;zh:boolean;back:()=>void;review:()=>void;canReview:boolean
  failed?:boolean;favorite?:ReactNode
}){
  const t=(en:string,cn:string)=>zh?cn:en
  const {row,nano,anchor}=item
  const type=row.kind==="group"?t("Public group","公开群组"):
    row.kind==="channel"?t("Public channel","公开频道"):label(row.kind,zh)
  const title=titleFor(row)
  const listed=row.state==="listed"
  const peer=["bot","channel","group"].includes(row.kind)
  const handle=peer && /^@[A-Za-z0-9_]{1,32}$/.test(row.description)
  const fields=[
    [t("Asset type","资产类型"),type],
    [row.kind==="phone_number"?t("Phone number","收藏号码"):row.kind==="username"||handle?
      t("Telegram username","Telegram 用户名"):t("Asset name","资产名称"),handle?row.description:title],
    ...(peer&&row.kind!=="bot"?[[row.kind==="channel"?t("Subscribers","订阅人数"):t("Members","成员数"),t("Unknown","未知")]]:[]),
    ...(!handle&&row.description?[[t("Description","商品说明"),row.description]]:[]),
    [t("Listed","上架日期"),new Date(row.listedAt*1000).toISOString().slice(0,10)]
  ]
  return <article className="w08-asset" data-asset={row.kind}>
    <header>
      <button type="button" data-list onClick={back} aria-label={t("Back to marketplace","返回商品市场")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7"/></svg>
      </button>
      <span className="asset-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24"><path d="M4 5.5h16v11H9l-5 3v-14Z"/><path d="M8 10h8M8 13h5"/></svg>
      </span>
      <div><h1 dir="auto">{title}</h1><p>{type}</p></div>
      <span className="asset-status" data-listed={listed}>{listed?t("For sale · demo","出售中 · 模拟"):t("Display only","仅展示")}</span>
    </header>
    <div className="asset-grid">
      <section aria-label={t("Price","价格")} className="asset-price asset-panel">
        <h2>{t("Sale price","出售价格")}</h2>
        <strong dir="ltr"><GramTokenMark className="asset-gram"/>{nano===null?t("Rate unavailable","汇率暂不可用"):gram(nano)+" GRAM"}</strong>
        <p>{anchor?anchor.replace(/\.?0+$/,"")+t(" USDT anchor"," USDT 锚定"):t("Fixed price","固定价格")}</p>
        <p className="asset-verification">{listed?t("Ownership · simulation only","所有权核验仅为模拟"):t("Ownership not confirmed","所有权尚未核实")}</p>
      </section>
      <section className="asset-data asset-panel" aria-label={t("Asset information","资产资料")}>
        <h2>{t("Asset information","资产资料")}</h2>
        <dl>{fields.map(([key,value])=><div key={key}><dt>{key}</dt><dd dir="auto">{value}</dd></div>)}</dl>
      </section>
      <section className="asset-actions" aria-label={t("Trade actions","交易操作")}>
        <button type="button" data-preview disabled={!listed||nano===null||!canReview} onClick={review}>
          {listed&&canReview?t("Review payment","预览付款确认"):t("Buy now — unavailable","立即购买 · 暂未开放")}
        </button>
        {failed&&<p role="alert">{t("Preview unavailable","付款预览暂不可用")}</p>}
        <p role="status">{t("Payment and delivery are disabled. Do not transfer funds or ownership.","付款和交付暂未开放，请勿转账或转移所有权。")}</p>
        {favorite}
      </section>
      <p className="asset-notice">{t("The listing may be suspended if ownership or sale authorization is no longer valid. Verification is not a payment guarantee.","所有权或销售授权失效时，挂牌可能暂停。确权核验不等于付款担保。")}</p>
    </div>
    <section className="asset-history" aria-label={t("Ownership history","所有权历史")}>
      <h2>{t("Verified marketplace history","本站可信交易历史")}</h2>
      <p className="asset-panel">{t("No verified transaction history is available in this preview.","当前预览没有可供展示的本站可信成交历史。")}</p>
    </section>
  </article>
}
