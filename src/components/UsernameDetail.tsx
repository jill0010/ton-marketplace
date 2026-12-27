import {matchingGift} from "../lib/gift-view"
import {GiftDetailMedia,giftAnimationUrl} from "./GiftDetailMedia"
import {useLayoutEffect,useRef,useState} from "react"
import {useMarketPhone} from "../hooks/useMarketPhone"
import {useLanguage} from "../lib/useLanguage"
import {auctionTon} from "../../supabase/functions/_shared/nft-auction-terms.ts"
import {bidValues,usdReference,usernameActions,type CollectibleView,type PeerDetail,type RecordLine} from "../lib/username-view"
import {MarketCounter} from "./MarketCountdown"
import {usernameCopy} from "../lib/username-copy"
import {OffchainMarketFrame} from "./OffchainMarketFrame"
import {GramTokenMark} from "./GramTokenMark"
import "./username-detail.css"

export type {CollectibleView} from "../lib/username-view"
export function Price({amount,unit=false,cutout=false}:{amount:bigint;unit?:boolean;cutout?:boolean}){
  // Read-only values (including the computed next bid) can exceed the submission cap.
  const [whole,fraction]=auctionTon(amount).split(".")
  const value=BigInt(whole).toLocaleString("en-US")+(fraction?"."+fraction:"")
  return <bdi className="ud-value" data-long={cutout&&value.length>13||undefined} dir="ltr"><GramTokenMark cutout={cutout}/><span>{value}{unit?" GRAM":<span className="sr-only"> GRAM</span>}</span></bdi>
}
function DateStamp({at}:{at:number}){
  const date=new Date(at*1000).toISOString()
  return <time dateTime={date} dir="ltr" title={date}>{date.slice(0,10)} <span>{date.slice(11,16)} UTC</span></time>
}
function Account({party,view}:{party:string;view:CollectibleView}){
  const name=party.length>15?party.slice(0,4)+"…"+party.slice(-4):party
  return <button className="ud-link" dir="ltr" title={party} onClick={()=>view.act("address",party)}>{name}</button>
}
function History({rows,view,bids=false}:{rows:readonly RecordLine[];view:CollectibleView;bids?:boolean}){
  const [count,show]=useState(3)
  const t=usernameCopy(useLanguage().language)
  const title=t(view.peer?"marketHistory":bids?"bids":"history")
  if(!rows.length)return view.peer?<section className="ud-history"><h2>{title}</h2>
    <div className="ud-no-trades">{t("noMarketHistory")}</div></section>:null
  return <section className="ud-history">
    <h2>{title}</h2>
    <div><table aria-label={title}><thead><tr>
      <th>{t(bids?"price":"trade")}</th><th>{t("date")}</th><th>{t(bids?"from":"buyer")}</th>
    </tr></thead><tbody>{rows.slice(0,count).map((row,i)=><tr key={i}>
      <td>{row.amount===null?t(row.event==="mint"?"minted":"transfer"):<Price amount={row.amount}/>}</td>
      <td><DateStamp at={row.at}/></td>
      <td><Account party={row.party} view={view}/></td>
    </tr>)}</tbody></table>
    {rows.length>count&&<button className="ud-more ud-link" onClick={()=>show(n=>n+6)}>{t("more")}</button>}</div>
  </section>
}
const icons={
  offer:"M2 7l4-3 5 2 5-2 6 3-2 9-3 1m-15-10 2 9 3 1m3-10-3 4c-1 2 1 3 3 2l3-3 6 6c1 1-1 3-2 2l-3-3m3 3c0 2-2 3-3 2l-3-3m3 3c-1 2-3 1-5-1l-3-3",
  contact:"M21 11a9 8 0 0 1-12 7.6L3 21l1.7-5.2A9 8 0 1 1 21 11Z",
  share:"M9 11l7-5M9 13l7 5M9 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0"
}
export function AuxiliaryIcon({name}:{name:keyof typeof icons}){
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[name]}/></svg>
}
function Auxiliary({items,view}:{items:(keyof typeof icons)[];view:CollectibleView}){
  const {language}=useLanguage()
  const t=usernameCopy(language)
  const ref=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const row=ref.current
    if(!row)return
    const fit=()=>{
      row.style.removeProperty("--aux-size")
      const total=Array.from(row.children).reduce((w,b)=>w+b.getBoundingClientRect().width,0)
      if(total>row.clientWidth&&row.clientWidth>0)
        row.style.setProperty("--aux-size",Math.floor(parseFloat(getComputedStyle(row).fontSize)*(row.clientWidth-4)/total*10)/10+"px")
    }
    fit()
    const observer=new ResizeObserver(fit)
    observer.observe(row)
    document.fonts.addEventListener("loadingdone",fit)
    return ()=>{observer.disconnect();document.fonts.removeEventListener("loadingdone",fit)}
  },[language,items.length])
  if(!items.length)return null
  return <div className="ud-aux" ref={ref}>{items.map(key=><button key={key} onClick={()=>view.act(key)}>
    <AuxiliaryIcon name={key}/>{t(key==="share"&&view.peer?.plainShare?"plainShare":key)}
  </button>)}</div>
}

export function PeerFields({peer,handle}:{peer:PeerDetail;handle:string}){
  const {language}=useLanguage()
  const t=usernameCopy(language)
  const n=peer.memberCount
  return <>
    <div><dt>{t("assetType")}</dt><dd>{peer.kind==="bot"?"Bot":t(peer.kind)}</dd></div>
    <div><dt>{t("name")}</dt><dd className="ud-text"><bdi dir="ltr">{handle}</bdi></dd></div>
    {peer.kind!=="bot"&&<div><dt>{t(peer.kind==="channel"?"subscribers":"members")}</dt>
      <dd>{typeof n==="number"&&Number.isSafeInteger(n)&&n>=0?n.toLocaleString(language):t("noData")}</dd></div>}
    <div><dt>{t("ownership")}</dt><dd data-proof={peer.ownership}>{t(peer.ownership)}</dd></div>
  </>
}

export function NameFields({number=false,handle}:{number?:boolean;handle:string}){
  const t=usernameCopy(useLanguage().language)
  return number?<div className="ud-number">
          <dt>{t("number")}</dt>
          <dd className="ud-text"><bdi dir="ltr">{handle}</bdi></dd>
          <dd className="ud-purpose">{t("numberUse")}</dd>
        </div>:<>
          <div><dt>{t("name")}</dt><dd className="ud-text"><bdi dir="ltr">@{handle}</bdi></dd></div>
          <div><dt>{t("url")}</dt><dd className="ud-text"><bdi dir="ltr">t.me/{handle}</bdi></dd></div>
        </>
}

export function SalePanel({amount,fixed,last=false,reference}:{amount:bigint|null;fixed:boolean|null;last?:boolean;reference?:React.ReactNode}){
  const {language,t:label}=useLanguage()
  const t=usernameCopy(language)
  return <>
    <h2>{t(fixed===null?"price":last?"lastListing":"salePrice")}</h2>
    <div className="ud-sale">{amount===null?(fixed===null?label("Price unavailable","价格暂不可用"):label("Rate unavailable","汇率暂不可用")):<Price amount={amount} unit/>}{reference}</div>
    {!last&&fixed!==null&&<p>{t(fixed?"fixed":"live")}</p>}
  </>
}

export function AuctionPanel({opening=false,high,step,minimum,percent,reference=()=>null,rules}:{
  opening?:boolean;high:bigint;step:bigint;minimum:bigint;percent:number;reference?:(amount:bigint)=>React.ReactNode;rules:React.ReactNode
}){
  const {language,t:label}=useLanguage()
  const t=usernameCopy(language)
    return <>
      <div className="ud-triple">
        <h2>{opening?label("Opening bid","起拍价"):t("high")}</h2><h2>{t("step")}</h2><h2>{t("minimum")}</h2>
        <div><Price amount={high}/>{reference(high)}</div>
        <div><Price amount={step}/><small dir="ltr">{percent}%</small></div>
        <div><Price amount={minimum}/>{reference(minimum)}</div>
      </div>
      <p>{rules}</p>
    </>
}

export function CollectibleDetail({view,kind,handle,back,review}:{
  review?:()=>void
  view:CollectibleView;kind:"username"|"phone_number"|"gift"|PeerDetail["kind"];handle:string;back:()=>void
}){
  const phone=useMarketPhone()
  const isGift=kind==="gift"
  const gift=isGift?matchingGift(view.gift,view.productId,handle,view.version):undefined
  const displayTitle=handle
  const source=isGift?view.product:undefined
  const product=source?.type==="gift"&&source.id===view.productId&&source.title===handle?source:undefined
  const t=usernameCopy(useLanguage().language)
  const {state:s,act,watching,verified,history}=view
  // A hybrid device can report hover:none even while using a mouse.
  useLayoutEffect(()=>{
    const root=document.documentElement
    const pointer=(e:PointerEvent)=>{
      if(root.dataset.udPointer!==e.pointerType)root.dataset.udPointer=e.pointerType
      if(e.type==="pointerdown")root.dataset.udFocus="pointer"
    }
    const keyboard=()=>{delete root.dataset.udFocus}
    document.addEventListener("pointerover",pointer,true)
    document.addEventListener("pointermove",pointer,true)
    document.addEventListener("pointerdown",pointer,true)
    document.addEventListener("keydown",keyboard,true)
    return ()=>{
      document.removeEventListener("pointerover",pointer,true)
      document.removeEventListener("pointermove",pointer,true)
      document.removeEventListener("pointerdown",pointer,true)
      document.removeEventListener("keydown",keyboard,true)
      delete root.dataset.udPointer
      keyboard()
    }
  },[])
  const peer=view.peer
  const active=!peer||(peer.kind!=="bot"&&peer.status==="sale"&&peer.ownership==="verified")
  const actionEligible=verified&&active&&(!isGift||!!gift)
  const proof=isGift?gift?.ownershipVerified===true&&!!gift.owner?.trim():verified
  const {primary,buyNow,auxiliary,remaining,watch,expired}=usernameActions({...view,verified:actionEligible})
  const tag=peer&&peer.status!=="sale"?peer.status:expired?"expired":s.kind
  const buy=primary==="buy"&&s.kind==="sale"?s.amount:buyNow
  const bidding=primary==="bid"
  const ownership=<History key={s.kind+"-owners"} rows={history} view={view}/>
  const bids=s.kind!=="sale"&&s.bids?.length?<History key={s.kind+"-bids"} bids rows={s.bids} view={view}/>:null
  function reference(amount:bigint){
    const usd=usdReference(amount,view.usd,view.now)
    return usd?<small dir="ltr">{usd}</small>:null
  }
  function pricePanel(){
    if(s.kind==="sale")return <SalePanel amount={s.amount} fixed={s.fixed} last={!!peer&&tag!=="sale"} reference={reference(s.amount)}/>
    if(s.kind==="sold")return <>
      <div className="ud-pair"><h2>{t("trade")}</h2><h2>{t("owner")}</h2>
        <div><Price amount={s.trade.amount} unit/></div><div><Account party={s.trade.party} view={view}/></div>
      </div>
      <p>{t("bought")} <DateStamp at={s.trade.at}/></p>
    </>
    return <AuctionPanel {...bidValues(s.terms)} reference={reference} rules={<button className="ud-link" onClick={()=>act("rules")}>{t("rules")}</button>}/>

  }
  return <article data-asset={kind} className="ud-wrap">
    <OffchainMarketFrame variant={review&&peer?"offchain":"collectible"} mobile={phone} goBack={back} backText={t("back")} title={kind==="username"?handle+".t.me":displayTitle}
      status={<span className="ud-tag" data-state={tag}>{t(tag==="held"?"displayOnly":tag)}</span>}
      subscribe={watch&&<button className="ud-link" onClick={()=>act("watch")}>{t(watching?"watching":"watch")}</button>}
      giftMedia={isGift&&<div className="ud-art">
        <GiftDetailMedia key={view.productId+":"+view.version}
          animationUrl={product?giftAnimationUrl(product)??undefined:undefined}
          imageUrl={product?.imageUrl||gift?.poster} poster={gift?.poster}
          title={displayTitle} replayLabel={t("replay")} missingLabel={t("missing")}/>
      </div>}
      price={pricePanel()}
      fields={peer?<PeerFields peer={peer} handle={handle}/>:<>
        {isGift?<>
          <div><dt>{t("owner")}</dt><dd>{gift?.owner?<Account party={gift.owner} view={view}/>:"—"}</dd></div>
          {(["model","backdrop","symbol"] as const).map(key=>{
            const trait=gift?.[key],rate=trait?.rarity
            return <div key={key}><dt>{t(key)}</dt><dd><bdi>{trait?.name||"—"}</bdi>
              {trait?.name&&rate!==undefined&&rate>=0&&rate<=100&&<small dir="ltr">{rate}%</small>}
            </dd></div>
          })}
          <div><dt>{t("issued")}</dt><dd>{gift?.issued!==undefined&&Number.isSafeInteger(gift.issued)&&gift.issued>=0?
            <>{gift.issued}{gift.total!==undefined&&Number.isSafeInteger(gift.total)&&gift.total>=gift.issued&&<> {t("of")} {gift.total}</>}</>:"—"}</dd></div>
        </>:kind==="phone_number"?<NameFields number handle={handle}/>:<NameFields handle={handle}/>}
        <div><dt>{t("ownership")}</dt><dd className={proof?"ud-verified":undefined}>{t(proof?"verified":"unknown")}</dd></div>
      </>}
      countdown={s.kind!=="sold"&&remaining>0?<MarketCounter key={view.productId+":"+s.kind} end={s.end}/>:null}
      actions={review&&s.kind==="sale"?<div className="ud-actions">
        <button type="button" className="ud-primary" data-review onClick={review}>
          <span>{t("buyFor")}</span><Price amount={s.amount} cutout/>
        </button>
      </div>:peer&&(tag==="held"||tag==="sale"&&buy===undefined)?
        <div className="ud-actions"><button type="button" data-preview="blocked" disabled className="ud-primary">
          {t(tag==="held"?"held":"unavailable")}</button></div>:(bidding||buy!==undefined)&&<div className="ud-actions" data-dual={bidding&&buy!==undefined||undefined}>
        {bidding&&<button className="ud-primary" data-preview="bid" onClick={()=>act("bid")}>{t("bid")}</button>}
        {buy!==undefined&&<button className="ud-primary" data-preview="buy" onClick={()=>act("buy")}>
          <span>{t("buyFor")}</span><Price amount={buy} cutout/>
        </button>}
      </div>}
      auxiliary={<Auxiliary items={auxiliary} view={view}/>}
      history={s.kind==="auction"?<>{bids}{ownership}</>:<>{ownership}{bids}</>}/>
  </article>
}
