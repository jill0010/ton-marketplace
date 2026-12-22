// Only imported by the isolated review build. No signer, bot, network or settlement code.
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react"
import {Link,useNavigate} from "react-router-dom"
import {MarketCategories} from "../../src/pages/HomePage"
import {useMarketPhone} from "../../src/hooks/useMarketPhone"
import {useLanguage} from "../../src/lib/useLanguage"
import {usernameCopy} from "../../src/lib/username-copy"
import {auctionResources} from "./auction-resources"
import {dialogCopy} from "./username-dialog-copy"
import {W08AssetDetail} from "../../src/components/W08AssetDetail"
import {gram,type DisplayItem} from "../../src/lib/unified-storefront"
import {bidValues,usernameActions,type Action,type AuctionTerms,type UsernameView,type UsernameState,type RecordLine} from "../../src/lib/username-view"
import {auctionNano,AUCTION_RESERVE_NANO} from "../../supabase/functions/_shared/nft-auction-terms"
import {catalog,market,useDemoAccount} from "./snapshot"
import "./username-dialog.css"

const scenarios=["standard","unverified","empty","elapsed","private","bothHistories","alternate","contact","share","eligible"] as const
type Options={scenario:typeof scenarios[number];mode:"sale"|"auction"|"sold";timer:boolean;offers:boolean;usd:boolean}
const defaults:Options={scenario:"standard",mode:"sale",timer:true,offers:true,usd:true}
const start=performance.now()
const clock=()=>catalog.now+Math.floor((performance.now()-start)/1000)
const exampleTerms={opening:"10000000000000",highest:"11365000000000",minimumStep:"10000000",stepBps:500}
// Same bid history, different synthetic listing terms. The shared helper prices both.
const alternateTerms={...exampleTerms,stepBps:250}
const exampleQuote={micros:710000n,observedAt:catalog.now,validUntil:catalog.now+86400}
const trade={amount:350000000000n,at:catalog.now-1800,party:"UQ4m_DEMO_only_8aK2"}
const past:RecordLine[]=[
  {at:catalog.now-360060,amount:280000000000n,party:"UQ7x_DEMO_only_2bP9"},
  {at:catalog.now-1055400,amount:null,party:"UQ2c_DEMO_only_6eR1"},
  {at:catalog.now-2262000,amount:195000000000n,party:"UQ8t_DEMO_only_9pW4"},
  {at:catalog.now-3046200,amount:135000000000n,party:"UQ6k_DEMO_only_5qR9"},
  {at:catalog.now-5607600,amount:null,party:"UQ1d_DEMO_only_7sK3"}
]
const bids=[
  {at:catalog.now-720,amount:BigInt(exampleTerms.highest),party:"wuji.ton"},
  {at:catalog.now-3580,amount:10700000000000n,party:"UQ3m_DEMO_only_7tB6"},
  {at:catalog.now-6780,amount:10000000000000n,party:"UQ9p_DEMO_only_2uK5"}
]
// Standalone states are review scenarios, not mutations of the public catalogue.
// Explicit synthetic evidence, deliberately not inferred from listing status.
const proofs=new Set(["nebula","solar","orbit"])
const watches=new Set<string>()
type Draft={status:"draft"|"sent"|"counter"|"keep"|"exclusive"|"expired";price:bigint;value:string;answer:string}
// One isolated review buyer. No production eligibility or exclusive checkout token.
const draftKey=(product:string,version:number)=>"DEMO-buyer/"+product+"@"+version
const drafts=new Map<string,Draft>()
const offerCounts=new Map<string,number>()
const parse=(s:string)=>{try{return auctionNano(s)}catch{return 0n}}
type Modal={kind:Action;value?:string;filtered?:boolean}
function Dialog({title,close,children,guide=false}:{title:string;close:()=>void;children:ReactNode;guide?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  const d=dialogCopy(useLanguage().language)
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  return <dialog ref={ref} aria-label={title} className="ud-dialog" data-guide={guide||undefined} onCancel={close}
    onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div><header><h2>{title}</h2><button aria-label={d("close")} onClick={close}>×</button></header>
      {guide?<><section className="ud-guide" tabIndex={0} aria-label={title}>{children}</section>
        <footer><Link className="ud-link" to="/support" state={{usernameHelp:true}}>{d("learn")}</Link>
          <button className="ud-link" onClick={close}>{d("close")}</button></footer></>:<>{children}<small>{d("demo")}</small></>}
    </div>
  </dialog>
}
// Keep link placement in the translation, and destinations out of it.
function guideLinks(text:string){
  return text.split(/(\[[^\]]+\])/g).map(part=>{
    if(!part.startsWith("["))return part
    const [key,label]=part.slice(1,-1).split("|")
    if(key==="assets")return <Link key={key} className="ud-link" to="/assets" state={{usernameHelp:true}}>{label}</Link>
    if(!Object.hasOwn(auctionResources,key))return label
    return <a key={key} className="ud-link" href={auctionResources[key as keyof typeof auctionResources]}
      target="_blank" rel="noopener noreferrer"><bdi>{label}</bdi></a>
  })
}
function AuctionGuide({terms}:{terms:AuctionTerms}){
  const {language}=useLanguage()
  const d=dialogCopy(language),t=usernameCopy(language)
  const {high,step,minimum,percent}=bidValues(terms)
  return <>
    <p>{guideLinks(d("use"))}</p>
    <h3>{d("prepare")}</h3>
    <ul><li>{guideLinks(d("walletSetup"))}</li><li>{guideLinks(d("fund"))}</li><li>{d("qualify")}</li></ul>
    <h3>{d("howBid")}</h3>
    <p>{d("rule")}</p>
    <dl>
      <div><dt>{d("opening")}</dt><dd dir="ltr">{gram(BigInt(terms.opening))} GRAM</dd></div>
      <div><dt>{t("high")}</dt><dd dir="ltr">{gram(high)} GRAM</dd></div>
      <div><dt>{d("floor")}</dt><dd dir="ltr">{gram(BigInt(terms.minimumStep))} GRAM</dd></div>
      <div><dt>{t("step")}</dt><dd dir="ltr">{percent}% · {gram(step)} GRAM</dd></div>
      <div><dt>{t("minimum")}</dt><dd dir="ltr">{gram(high)} + {gram(step)} = {gram(minimum)} GRAM</dd></div>
      <div><dt>{d("reserve")}</dt><dd dir="ltr">{gram(AUCTION_RESERVE_NANO)} GRAM</dd></div>
    </dl>
    <p>{d("submitBid")}</p>
    <h3>{d("endTitle")}</h3>
    <p>{d("extend")}</p><p>{d("refund")}</p><p>{guideLinks(d("delivery"))}</p>
    <small>{d("demo")}</small>
  </>
}
function Offer({asset,filtered}:{asset:string;filtered:boolean}){
  const lang=useLanguage().language
  const d=dialogCopy(lang),t=usernameCopy(lang)
  const initial=drafts.get(asset)
  const [value,edit]=useState(initial?.value??"")
  const [answer,reply]=useState(initial?.answer??"")
  const [status,set]=useState<Draft["status"]>(initial?.status??"draft")
  const [price,amount]=useState(initial?.price??0n)
  useEffect(()=>{drafts.set(asset,{value,answer,status,price})},[asset,value,answer,status,price])
  const sent=status==="sent",counter=status==="counter"
  const count=offerCounts.get(asset)??0
  return <>
    <p>{d("free")}</p><p>{d("guide")}</p>
    {status==="draft"&&<>
      <label>GRAM<input inputMode="decimal" dir="ltr" value={value} onChange={e=>edit(e.target.value)}/></label>
      <button disabled={!parse(value)||count>=3} onClick={()=>{
        offerCounts.set(asset,count+1);amount(parse(value));set(filtered?"keep":"sent")
      }}>{count>=3?d("limit"):d("submit")}</button>
    </>}
    {(sent||counter||status==="exclusive")&&<strong dir="ltr">{gram(price)} GRAM</strong>}
    {sent&&<>
      <button className="sub" disabled={count>=3} onClick={()=>set("draft")}>{count>=3?d("limit"):d("change")}</button>
      <details><summary>{d("seller")}</summary><p>{d("guide")}</p>
        <button onClick={()=>set("exclusive")}>{d("accept")}</button>
        <button className="sub" onClick={()=>set("keep")}>{d("keep")}</button>
        <label>{d("counter")} · GRAM<input dir="ltr" inputMode="decimal" value={answer} onChange={e=>reply(e.target.value)}/></label>
        <button disabled={!parse(answer)} onClick={()=>{amount(parse(answer));set("counter")}}>{d("counter")}</button>
      </details>
    </>}
    {counter&&<button onClick={()=>set("exclusive")}>{d("accept")}</button>}
    {(sent||counter)&&<button className="sub" onClick={()=>{edit("");reply("");set("draft")}}>{d("withdraw")}</button>}
    {status==="keep"&&<p>{d("keep")}</p>}
    {status==="exclusive"&&<p>{d("exclusive")}</p>}
    {(sent||counter||status==="exclusive")&&<button className="sub" onClick={()=>set("expired")}>{d("expire")}</button>}
    {status==="expired"&&<p>{t("expired")}</p>}
    {(status==="expired"||status==="keep")&&<button onClick={()=>set("draft")}>{d("submit")}</button>}
  </>
}

function ReviewAction({modal,view,close,review,toggle,handle}:{
  modal:Modal;view:UsernameView;close:()=>void;review:()=>void;toggle:()=>void;handle:string
}){
  const lang=useLanguage().language
  const t=usernameCopy(lang),d=dialogCopy(lang)
  const {ton,telegram,wallet,login}=useDemoAccount()
  const k=modal.kind
  const s=view.state
  const minimum=s.kind==="auction"?bidValues(s.terms).minimum:0n
  const [bid,change]=useState(gram(minimum))
  const [done,confirm]=useState(false)
  const [verifiedDemo,simulateVerification]=useState(false)
  const link=useRef<HTMLInputElement>(null)
  const title=k==="address"?d(k):t(k)
  const needWallet=<button onClick={()=>wallet(true)}>{d("wallet")}</button>
  const needTelegram=<button onClick={()=>login(true)}>{d("login")}</button>
  const promo=done&&telegram&&ton
  const eligible=usernameActions(view)
  if((k==="buy"||k==="bid")&&eligible.primary!==k)return null
  if((k==="offer"||k==="contact"||k==="share")&&!eligible.auxiliary.includes(k))return null
  return <Dialog title={title} close={close} guide={k==="rules"}>
    {k==="watch"&&<>
      <p>{d("watchNote")}</p><p>{d("guide")}</p>
      {!telegram?needTelegram:<button onClick={toggle}>{view.watching?d("stop"):t("watch")}</button>}
    </>}
    {k==="offer"&&(!ton?<><p>{d("free")}</p>{needWallet}</>:<Offer asset={draftKey(view.productId,view.version)} filtered={modal.filtered===true}/>)}
    {k==="contact"&&<><p>{d("fee")}</p>
      {!ton?needWallet:!done?<button onClick={()=>confirm(true)}>{d("feeView")}</button>:<>
        <strong dir="ltr">1 GRAM · DEMO</strong>
        {!verifiedDemo?<button onClick={()=>simulateVerification(true)}>{d("verify")}</button>:<>
          <strong dir="ltr">seller@example.invalid</strong><p>{d("earnings")}</p>
        </>}
      </>}
    </>}
    {k==="share"&&<><p>{d("promo")}</p>
      <input dir="ltr" readOnly ref={link} value={"https://freegment.invalid/username/"+encodeURIComponent(handle)+(promo?"?ref=DEMO":"")}/>
      <button className="sub" onClick={()=>link.current?.select()}>{d("select")}</button>
      {!ton?needWallet:!telegram?needTelegram:!promo?<button onClick={()=>confirm(true)}>{d("referral")}</button>:<details><summary>My Rewards · DEMO</summary>
        <p>{d("attribution")}</p><p>{d("withdrawal")}</p>
      </details>}</>}
    {k==="rules"&&s.kind==="auction"&&<AuctionGuide terms={s.terms}/>}
    {k==="bid"&&s.kind==="auction"&&<>
      <label>{t("minimum")} · {gram(minimum)} GRAM<input dir="ltr" inputMode="decimal" value={bid} onChange={e=>{change(e.target.value);confirm(false)}}/></label>
      {!ton?needWallet:<button onClick={()=>confirm(true)}>{d("tryBid")}</button>}
      {done&&ton&&<p role="status">{parse(bid)>=minimum?d("valid"):d("invalid")}</p>}
      {done&&ton&&parse(bid)>=minimum&&<strong dir="ltr">{gram(parse(bid))} + {gram(AUCTION_RESERVE_NANO)} GRAM</strong>}
    </>}
    {k==="buy"&&s.kind==="sale"&&<><strong dir="ltr">{handle}.t.me · {gram(s.amount)} GRAM</strong>
      {!ton?needWallet:<button onClick={review}>{d("confirm")}</button>}</>}
    {k==="address"&&<p dir="ltr">{modal.value}</p>}
  </Dialog>
}

export function UsernameReview({item,back,review,ready}:{item:DisplayItem;back:()=>void;review:()=>void;ready:boolean}){
  const {row,nano}=item
  const phone=useMarketPhone()
  const go=useNavigate()
  const {telegram,ton:walletConnected}=useDemoAccount()
  const handle=row.title.replace(/^@/,"")
  const baseEnd=market.ordered.find(r=>r.key===row.productId)?.endsAt
  const [options,update]=useState(defaults)
  const [now,tick]=useState(clock)
  const [modal,open]=useState<Modal|null>(null)
  const [watching,watch]=useState(()=>watches.has(row.productId))
  useEffect(()=>{
    if(window.parent===window)return
    const receive=(e:MessageEvent)=>{
      if(e.source!==window.parent||e.data?.kind!=="username-options")return
      const {mode,timer,offers,usd,scenario}=e.data
      if(!scenarios.includes(scenario))return
      if(!["sale","auction","sold"].includes(mode)||![timer,offers,usd].every(v=>typeof v==="boolean"))return
      open(null)
      update({mode,timer,offers,usd,scenario})
    }
    window.addEventListener("message",receive)
    window.parent.postMessage({kind:"username-open",hasDeadline:baseEnd!==undefined},"*")
    return ()=>{
      window.removeEventListener("message",receive)
      window.parent.postMessage({kind:"username-close"},"*")
    }
  },[baseEnd])
  const {scenario}=options
  const elapsed=scenario==="elapsed"
  const state:UsernameState=options.mode==="auction"?
    {kind:"auction",terms:scenario==="alternate"?alternateTerms:exampleTerms,end:elapsed?catalog.now:catalog.now+42721,bids}:options.mode==="sold"?
    {kind:"sold",trade}:
    {kind:"sale",amount:nano??0n,fixed:row.priceMode==="fixed_gram",acceptOffers:options.offers,
      end:options.timer&&baseEnd!==undefined?(elapsed?catalog.now:baseEnd):undefined}
  const end=state.kind==="sold"?undefined:state.end
  useEffect(()=>{
    const sync=()=>tick(clock())
    if(options.mode==="sold"){sync();return}
    // Wake on the next simulated server second, never on animation completion.
    let deadline:ReturnType<typeof setTimeout>
    const refresh=()=>{
      clearTimeout(deadline)
      const sample=clock()
      tick(sample)
      if(!document.hidden&&end!==undefined&&sample<end){
        deadline=setTimeout(refresh,Math.ceil(1000-(performance.now()-start)%1000))
      }
    }
    refresh()
    const expiry=options.usd?setTimeout(sync,Math.max(0,exampleQuote.validUntil-clock())*1000):undefined
    window.addEventListener("resize",sync)
    window.addEventListener("pageshow",refresh)
    document.addEventListener("visibilitychange",refresh)
    return ()=>{
      clearTimeout(deadline)
      clearTimeout(expiry)
      window.removeEventListener("resize",sync)
      window.removeEventListener("pageshow",refresh)
      document.removeEventListener("visibilitychange",refresh)
    }
  },[end,options.mode,options.usd])
  // An offer must never revive after a sold, expired or unverified fixture.
  const invalidate=state.kind!=="sale"||!state.acceptOffers||!ready||scenario==="unverified"||
    (end!==undefined&&now>=end)
  useEffect(()=>{
    if(invalidate)drafts.delete(draftKey(row.productId,row.version))
  },[invalidate,row.productId,row.version])
  const sold=state.kind==="sold"
  const view:UsernameView={
    productId:row.productId,version:row.version,state,now,verified:scenario!=="unverified"&&proofs.has(handle)&&row.state==="listed",
    history:state.kind==="sold"?[state.trade,...past]:
      scenario==="empty"||(state.kind==="auction"&&scenario!=="bothHistories")?[]:past,
    usd:options.usd&&!sold?exampleQuote:undefined,
    permissions:{trade:ready,offer:ready,watch:true,contact:ready&&(!sold||scenario==="contact"||scenario==="eligible"),
      share:ready&&(!sold||scenario==="share"||scenario==="eligible")},
    watching:telegram&&watching,act:(kind,value)=>open({kind,value,filtered:scenario==="private"})
  }
  return <>
    {phone&&<div className="market-home ud-tabs"><MarketCategories market selectedType="username"
      selectCategory={category=>category==="username"?back():go("/?category="+category)}/></div>}
    <W08AssetDetail item={item} back={back} review={review} canReview={ready} username={view}/>
    {modal&&<ReviewAction key={modal.kind+":"+telegram+":"+walletConnected} modal={modal} view={view} handle={handle} close={()=>open(null)}
      review={review} toggle={()=>{
        if(!telegram)return
        if(watching)watches.delete(row.productId)
        else watches.add(row.productId)
        watch(!watching);open(null)
      }}/>}
  </>
}
