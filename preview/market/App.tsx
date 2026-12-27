import "../../src/polyfills/buffer"
import {useState,useEffect,useLayoutEffect} from "react"
import {createRoot} from "react-dom/client"
import {Link,MemoryRouter,Route,Routes,useLocation,useParams,useNavigate,Navigate} from "react-router-dom"
import {useLanguage} from "../../src/lib/useLanguage"
import {LanguageProvider,type Language} from "../../src/lib/language"
import {Layout} from "../../src/components/Layout"
import {HomePage} from "../../src/pages/HomePage"
import {MarketplaceInfoPage} from "../../src/pages/MarketplaceInfoPage"
import {BuyerHistory,CheckoutConfirm} from "../../src/components/UnifiedStorefront"
import {MarketTime,useDeadlineNow} from "../../src/components/MarketCountdown"
import {validEnd} from "../../src/lib/market-time"
import {clockFor} from "../../src/lib/market-clock"
import {usernameCopy} from "../../src/lib/username-copy"
import {AssetsIntro} from "../../src/components/AssetsIntro"
import {auctionResources} from "./auction-resources"
import {dialogCopy} from "./username-dialog-copy"
import {useDemoAccount} from "./snapshot"
import {CollectibleReview} from "./UsernameReview"
import {W08AssetDetail} from "../../src/components/W08AssetDetail"
import {route} from "../w08/routes"
import {DemoAccounts,market,catalog,views,orders,peers,peerId,previews} from "./snapshot"
import "../../src/index.css"

declare const INITIAL:string
function Hold(){
  return <section role="status">此入口保留，离线预览未连接真实服务。 <Link className="text-sky-300" to="/">返回商城</Link></section>
}
// Same /assets landing view. Never load, sign for or imply ownership of a live NFT.
function ReviewPortfolio(){
  const {ton,wallet}=useDemoAccount()
  const {language,t}=useLanguage()
  return <div className="mx-auto max-w-6xl space-y-6">
    <AssetsIntro connected={ton} connect={()=>wallet(true)}/>
    <p className="text-sm text-zinc-400">{dialogCopy(language)("demo")}</p>
    {ton&&<section><h2>{t("Usernames","用户名")}</h2><p dir="ltr">@demo_portfolio</p></section>}
  </div>
}
// Only timed fixtures take part. A preset supplies a new immutable demo
// snapshot, never a deadline calculated by a product component.
const standard={source:market,auctionEnd:catalog.now+42721}
const examples=[86405,3605,65,25,5,259500,7200,570,0]
function useTimeExample(){
  const [example,setExample]=useState(standard)
  const navigate=useNavigate()
  useEffect(()=>{
    const receive=(e:MessageEvent)=>{
      if(e.source!==window.parent)return
      if(e.data?.kind==="market-view"){
        const category=e.data.category
        if(["offchain","number","username","gift"].includes(category))navigate("/?category="+category)
        else if(category==="detail")navigate("/username/nebula")
        else if(category==="numberDetail")navigate("/product/00000000-0000-4000-8000-000000000003")
      }
      if(e.data?.kind!=="time-example")return
      const seconds=e.data.seconds
      if(seconds===null){setExample({...standard,source:{...market}});return}
      if(!examples.includes(seconds))return
      const end=market.now+seconds
      const source={...market,ordered:market.ordered.map(f=>f.endsAt===undefined?f:{...f,endsAt:end})}
      clockFor(source)
      setExample({source,auctionEnd:end})
    }
    window.addEventListener("message",receive)
    return ()=>window.removeEventListener("message",receive)
  },[navigate])
  return example
}
function Detail({source,auctionEnd}:typeof standard){
  const {id,chatId,manualUsername,username}=useParams()
  const {pathname,key}=useLocation()
  const go=useNavigate()
  const [order,setOrder]=useState(false)
  useLayoutEffect(()=>{window.scrollTo(0,0)},[key])
  const peer=peers.findIndex(p=>chatId?p.source==="customer"&&p.chat_id===chatId:
    !!manualUsername&&p.source==="manual"&&p.username===manualUsername.toLowerCase())
  const productId=username?route("#/username/"+username,catalog.items).id:
    chatId||manualUsername?peerId(peer):id
  const item=views.find(x=>x.row.productId===productId)
  const factKey=peer>=0?peers[peer]?.username:peers.find((_,i)=>peerId(i)===productId)?.username??productId
  const end=source.ordered.find(f=>f.key===factKey)?.endsAt
  const confirming=pathname.startsWith("/confirm/")
  const now=useDeadlineNow([confirming?end:undefined])
  if(!item || (!chatId&&!manualUsername&&["channel","group","bot"].includes(item.row.kind)&&!confirming))return <Hold/>
  const {row,nano}=item
  const alias=peers[peer]?.username
  const p=previews[row.productId]
  const ready=row.kind!=="bot"&&row.state==="listed"&&nano!==null&&p?.version===row.version&&
    BigInt(p.totalNano)===nano+BigInt(p.extraNano)
  if(confirming){
    if(!ready||end!==undefined&&(!validEnd(end)||now>=end))return <Hold/>
    return <CheckoutConfirm item={item} order={order} toggle={()=>setOrder(!order)}
      back={<button type="button" className="mb-4 text-sky-300" onClick={()=>key==="default"?go("/"):go(-1)}>← 返回商品详情</button>}
      p={{...p,orderId:p.reference,currency:"GRAM",network:"TON · 模拟",recipient:"DEMO · 无效地址",expiresAt:catalog.now+35}}/>
  }
  if((row.kind==="username"||row.kind==="phone_number")&&nano!==null)return <CollectibleReview key={row.productId+"@"+row.version} baseEnd={end} auctionEnd={auctionEnd} item={item} ready={ready}
    back={()=>key==="default"?go("/?category="+(row.kind==="phone_number"?"number":"username")):go(-1)}
    review={()=>go("/confirm/"+row.productId)}/>
  return <W08AssetDetail end={end} item={item} handle={alias} canReview={ready}
    share={()=>{window.parent.postMessage({kind:"path",path:pathname},"*")}}
    back={()=>key==="default"?go("/?category="+(alias?"offchain":row.kind==="phone_number"?"number":row.kind)):go(-1)}
    review={()=>go("/confirm/"+row.productId)}/>
}
// The sandbox cannot access storage. Only a manual choice is sent to the review shell.
const reviewPreference={
  read:()=>document.documentElement.getAttribute("data-review-language"),
  write:(language:Language)=>window.parent.postMessage({kind:"review-language",language},"*"),
}
function Shop(){
  const {language}=useLanguage()
  useLayoutEffect(()=>{
    document.documentElement.lang=language==="zh"?"zh-CN":language
    document.documentElement.dir=language==="ar"?"rtl":"ltr"
  },[language])
  const navigate=useNavigate()
  useEffect(()=>{
    function localAd(e:MouseEvent){
      if((e.target as Element)?.closest('a[rel~="sponsored"][href="/about"]')){
        e.preventDefault()
        if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey)navigate("/about")
      }
    }
    document.addEventListener("click",localAd)
    return ()=>document.removeEventListener("click",localAd)
  },[navigate])
  const {pathname,search,key,state}=useLocation()
  useEffect(()=>{window.parent.postMessage({kind:"view",path:pathname+search},"*")},[pathname,search])
  const example=useTimeExample()
  return <MarketTime.Provider value={clockFor(example.source)}><Routes><Route element={<Layout marketReview/>}>
    <Route index element={<HomePage key={key} market={example.source}/>}/>
    <Route path="/channels" element={<Navigate to="/?category=offchain" replace/>}/>
    <Route path="/channels/orders" element={<><Link className="text-sky-300" to="/?category=offchain">← 返回商城</Link><BuyerHistory orders={orders}/></>}/>
    {["/username/:username","/product/:id","/channels/:chatId","/channels/manual/:manualUsername","/confirm/:id"]
      .map(path=><Route key={path} path={path} element={<Detail key={pathname} {...example}/>}/>)}
    {["/about","/terms","/privacy","/top-auctions","/support","/assets"].map(path=>
      <Route key={path} path={path} element={<>
        {(path==="/support"||path==="/assets")&&state?.usernameHelp===true&&<div className="ud-help">
          <button type="button" className="ud-back" onClick={()=>navigate(-1)}>{usernameCopy(language)("back")}</button>
        </div>}
        {path==="/assets"?<ReviewPortfolio/>:<MarketplaceInfoPage/>}
      </>}/>)}
    <Route path="*" element={<Hold/>}/>
  </Route></Routes></MarketTime.Provider>
}
// Prevent modifier-clicks, outbound navigation and context menu escape in the review copy.
document.addEventListener("click",e=>{
  const a=(e.target as Element)?.closest("a")
  if(e.isTrusted&&a?.closest(".ud-guide")&&Object.values(auctionResources).some(href=>href===a.href)){
    e.preventDefault()
    window.parent.postMessage({kind:"auction-resource",href:a.href},"*")
    return
  }
  if(a && (e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||!a.getAttribute("href")?.startsWith("/")))e.preventDefault()
},true)
document.addEventListener("auxclick",e=>e.preventDefault())
createRoot(document.getElementById("root")!).render(<LanguageProvider preference={reviewPreference}>
  <MemoryRouter initialEntries={[document.documentElement.getAttribute("data-review-path")||INITIAL]}><DemoAccounts><Shop/></DemoAccounts></MemoryRouter>
</LanguageProvider>)
