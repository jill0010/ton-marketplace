import {useLayoutEffect,useRef,useState} from "react"
import {useMarketPhone} from "../hooks/useMarketPhone"
import {useLanguage} from "../lib/useLanguage"
import {gram} from "../lib/unified-storefront"
import {bidValues,usdReference,usernameActions,type CollectibleView,type RecordLine} from "../lib/username-view"
import {MarketCounter} from "./MarketCountdown"
import {usernameCopy} from "../lib/username-copy"
import {OffchainMarketFrame} from "./OffchainMarketFrame"
import {GramTokenMark} from "./GramTokenMark"
import "./username-detail.css"

export type {CollectibleView} from "../lib/username-view"
function Price({amount,unit=false,cutout=false}:{amount:bigint;unit?:boolean;cutout?:boolean}){
  const [whole,fraction]=gram(amount).split(".")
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
  if(!rows.length)return null
  const title=t(bids?"bids":"history")
  return <section className="ud-history">
    <h2>{title}</h2>
    <div><table aria-label={title}><thead><tr>
      <th>{t(bids?"price":"trade")}</th><th>{t("date")}</th><th>{t(bids?"from":"buyer")}</th>
    </tr></thead><tbody>{rows.slice(0,count).map((row,i)=><tr key={i}>
      <td>{row.amount===null?t("transfer"):<Price amount={row.amount}/>}</td>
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
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[key]}/></svg>{t(key)}
  </button>)}</div>
}

export function CollectibleDetail({view,kind,handle,back}:{
  view:CollectibleView;kind:"username"|"phone_number";handle:string;back:()=>void
}){
  const phone=useMarketPhone()
  const number=kind==="phone_number"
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
  const {primary,buyNow,auxiliary,remaining,watch,expired}=usernameActions(view)
  const buy=primary==="buy"&&s.kind==="sale"?s.amount:buyNow
  const bidding=primary==="bid"
  const ownership=<History key={s.kind+"-owners"} rows={history} view={view}/>
  const bids=s.kind!=="sale"&&s.bids?.length?<History key={s.kind+"-bids"} bids rows={s.bids} view={view}/>:null
  function reference(amount:bigint){
    const usd=usdReference(amount,view.usd,view.now)
    return usd?<small dir="ltr">{usd}</small>:null
  }
  function pricePanel(){
    if(s.kind==="sale")return <>
      <h2>{t("salePrice")}</h2>
      <div className="ud-sale"><Price amount={s.amount} unit/>{reference(s.amount)}</div>
      <p>{t(s.fixed?"fixed":"live")}</p>
    </>
    if(s.kind==="sold")return <>
      <div className="ud-pair"><h2>{t("trade")}</h2><h2>{t("owner")}</h2>
        <div><Price amount={s.trade.amount} unit/></div><div><Account party={s.trade.party} view={view}/></div>
      </div>
      <p>{t("bought")} <DateStamp at={s.trade.at}/></p>
    </>
    const {high,step,minimum,percent}=bidValues(s.terms)
    return <>
      <div className="ud-triple">
        <h2>{t("high")}</h2><h2>{t("step")}</h2><h2>{t("minimum")}</h2>
        <div><Price amount={high}/>{reference(high)}</div>
        <div><Price amount={step}/><small dir="ltr">{percent}%</small></div>
        <div><Price amount={minimum}/>{reference(minimum)}</div>
      </div>
      <p><button className="ud-link" onClick={()=>act("rules")}>{t("rules")}</button></p>
    </>
  }
  return <article data-asset={kind} className="ud-wrap">
    <OffchainMarketFrame variant="collectible" mobile={phone} goBack={back} backText={t("back")} title={number?handle:handle+".t.me"}
      status={<span className="ud-tag" data-state={expired?"expired":s.kind}>{t(expired?"expired":s.kind)}</span>}
      subscribe={watch&&<button className="ud-link" onClick={()=>act("watch")}>{t(watching?"watching":"watch")}</button>}
      price={pricePanel()}
      fields={<>
        {number?<div className="ud-number">
          <dt>{t("number")}</dt>
          <dd className="ud-text"><bdi dir="ltr">{handle}</bdi></dd>
          <dd className="ud-purpose">{t("numberUse")}</dd>
        </div>:<>
          <div><dt>{t("name")}</dt><dd className="ud-text"><bdi dir="ltr">@{handle}</bdi></dd></div>
          <div><dt>{t("url")}</dt><dd className="ud-text"><bdi dir="ltr">t.me/{handle}</bdi></dd></div>
        </>}
        <div><dt>{t("ownership")}</dt><dd className={verified?"ud-verified":undefined}>{t(verified?"verified":"unknown")}</dd></div>
      </>}
      countdown={s.kind!=="sold"&&remaining>0?<MarketCounter key={view.productId+":"+s.kind} end={s.end}/>:null}
      actions={(bidding||buy!==undefined)&&<div className="ud-actions" data-dual={bidding&&buy!==undefined||undefined}>
        {bidding&&<button className="ud-primary" data-preview="bid" onClick={()=>act("bid")}>{t("bid")}</button>}
        {buy!==undefined&&<button className="ud-primary" data-preview="buy" onClick={()=>act("buy")}>
          <span>{t("buyFor")}</span><Price amount={buy} cutout/>
        </button>}
      </div>}
      auxiliary={<Auxiliary items={auxiliary} view={view}/>}
      history={s.kind==="auction"?<>{bids}{ownership}</>:<>{ownership}{bids}</>}/>
  </article>
}
