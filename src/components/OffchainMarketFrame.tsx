import {BackArrow} from "./BackArrow"
import type {ReactNode} from "react"
import {GramTokenMark} from "./GramTokenMark"
import {useLanguage} from "../lib/useLanguage"

// The actual OffchainMarketPage shell, shared by its original routes and W08.
// Only values, asset fields and callbacks vary. No catalog or wallet imports.
type CollectibleSlots={
  variant:"collectible"|"offchain";mobile:boolean;goBack:()=>void;backText:string;title:string;status:ReactNode
  giftMedia?:ReactNode;subscribe:ReactNode;price:ReactNode;fields:ReactNode;actions:ReactNode
  countdown:ReactNode;auxiliary:ReactNode;history:ReactNode
}
type Props={
  goBack:()=>void; copyLink:()=>void; copied:boolean; empty?:ReactNode
  title:string; typeName:string; reserved:boolean; amount:string; pricing:ReactNode
  verification:ReactNode; fields:ReactNode; actions:ReactNode; history:ReactNode
  media?:ReactNode; unavailable?:boolean; unavailableLabel?:string
}
function TransferNotice(){
  const {t}=useLanguage()
  return <p role="status" className="text-xs leading-5 text-amber-200">{t("Payment and delivery are disabled. Do not transfer funds or ownership.", "付款和交付暂未开放，请勿转账或转移所有权。")}</p>
}
export function OffchainMarketFrame(props:Props|CollectibleSlots){
  const {t}=useLanguage()
  if("variant" in props){
    const price=<section className="ud-price" aria-label={t("Price","价格")}>{props.price}</section>
    const fields=<dl className="ud-fields" aria-label={t("Asset information","资产资料")}>{props.fields}</dl>
    return <section className="mx-auto w-full max-w-3xl text-zinc-100 user-detail">
      <button type="button" data-list onClick={props.goBack} className="ud-back">
        <BackArrow/>{props.backText}
      </button>
      <header className="ud-heading">
        <h1 dir="ltr">{props.title}</h1>{props.status}{!props.mobile&&props.subscribe}
      </header>
      <div className="ud-grid grid min-w-0 grid-cols-1 items-stretch gap-3 md:grid-cols-2">
        {props.giftMedia?<>{props.giftMedia}{fields}{price}</>:<>{price}{fields}</>}
        {props.countdown}
        {props.variant==="offchain"
          ? <div className="ud-actions gap-2">{props.actions}<TransferNotice/></div>
          : props.actions}
      </div>
      {props.auxiliary}
      {props.mobile&&props.subscribe&&<div className="ud-subscribe">{props.subscribe}</div>}
      {props.history}
    </section>
  }
  const {goBack,copyLink,copied,empty,title,typeName,reserved,amount,
    pricing,verification,fields,actions,history,media,unavailable,unavailableLabel}=props
  const panel = "min-w-0 rounded-xl border border-white/10 bg-[#191e25] p-3 sm:p-4"

  return <section className="mx-auto w-full max-w-3xl space-y-4 text-zinc-100">
    <header className="flex flex-wrap items-center gap-3">
      <button type="button" data-list onClick={goBack} aria-label={t("Back to marketplace", "返回商品市场")} title={t("Back to marketplace", "返回商品市场")} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
        <BackArrow className="h-6 w-6"/>
      </button>
      {title && <span aria-hidden="true" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-500/10 text-sky-300">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6"><path d="M4 5.5h16v11H9l-5 3v-14Z"/><path d="M8 10h8M8 13h5"/></svg>
        </span>}
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-2xl font-bold tracking-tight text-white sm:text-3xl">{title ? <span dir="ltr">{title}</span> : t("Asset details", "资产详情")}</h1>
        {title && <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">{typeName}</p>}
      </div>
      {title && <span className={reserved || unavailable ? "rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200" : "rounded-lg bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300"}>
        {unavailable ? unavailableLabel??t("Display only","仅展示") : reserved ? t("Reserved", "已预订") : t("For sale", "出售中")}
      </span>}
    </header>

    {empty ?? <>
      {/* Shared grid rows stretch naturally to the height of the taller panel. */}
      <div className="grid min-w-0 grid-cols-1 items-stretch gap-3 md:grid-cols-2">
        <section aria-label={t("Price", "价格")} className={panel + " order-1 flex h-full flex-col md:col-start-1 md:row-start-1"}>
          <h2 className="text-sm font-semibold text-[#9aabba]">{t("Sale price", "出售价格")}</h2>
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2 text-xl font-bold text-white sm:text-2xl">
            <GramTokenMark className="h-7 w-7 shrink-0"/>
            <span className="break-all" dir="ltr">{amount}</span>
          </div>
          <p className="mt-2 text-xs text-zinc-400">{pricing}</p>
          <div className="mt-auto pt-3 text-xs leading-5 text-zinc-400">{verification}</div>
        </section>

        <section aria-label={t("Asset information", "资产资料")} className={panel + " order-3 h-full md:col-start-2 md:row-start-1"}>
          <h2 className="mb-2 text-sm font-semibold text-white">{t("Asset information", "资产资料")}</h2>
          {media}
          <dl className="divide-y divide-white/10 text-sm">
            {fields}
          </dl>
        </section>

        <section aria-label={t("Trade actions", "交易操作")} className="order-2 flex min-w-0 flex-col gap-2 md:col-start-1 md:row-start-2">
          {actions}
          <TransferNotice/>
          <button type="button" onClick={() => void copyLink()} className="self-center text-xs text-zinc-400 hover:text-sky-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">{copied ? t("Link copied", "链接已复制") : t("Share", "分享")}</button>
        </section>

        <div className="order-4 min-w-0 space-y-1 px-1 text-xs leading-5 text-zinc-400 md:col-start-2 md:row-start-2">
          <p>{t("The listing may be suspended if ownership or sale authorization is no longer valid. Verification is not a payment guarantee.", "所有权或销售授权失效时，挂牌可能暂停。确权核验不等于付款担保。")}</p>
        </div>
      </div>

      <section aria-label={t("Ownership history", "所有权历史")} className="space-y-2">
        <h2 className="text-base font-semibold text-white">{t("Verified marketplace history", "本站可信交易历史")}</h2>
        <p className={panel + " text-xs leading-5 text-zinc-400"}>{history}</p>
      </section>
    </>}
  </section>
}
