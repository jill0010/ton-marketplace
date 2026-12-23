import {useEffect,useState,type ReactNode} from "react"
import {useLocation,useNavigate,useParams} from "react-router-dom"
import {readCatalog,readItem,samePrice,selectionFor,versionParam,type StorefrontRead,type ProjectedCatalog} from "../lib/storefront-reader"
import {titleFor,type DisplayItem,type Selection} from "../lib/unified-storefront"
import {clockFor} from "../lib/market-clock"
import {useLanguage} from "../lib/useLanguage"
import {usernameCopy} from "../lib/username-copy"
import {BackArrow} from "./BackArrow"
import {DetailCategories} from "./MarketCategories"
import {CollectibleDetail,type CollectibleView} from "./UsernameDetail"
import {BuyerHistory,CheckoutConfirm} from "./UnifiedStorefront"
export type {StorefrontRead}

// A reader belongs to one authenticated scope. Changing or losing the
// principal replaces the reader and masks the previous result synchronously.
type Props={read:StorefrontRead}
type Timed={now:number;until?:number}
async function catalog(read:StorefrontRead){
  const r=await read({action:"catalog"})
  if(r.action!=="catalog")throw Error()
  return {data:readCatalog(r.catalog),now:r.catalog.now,until:r.catalog.rate?.validUntil}
}
async function history(read:StorefrontRead){
  const r=await read({action:"orders"})
  if(r.action!=="orders")throw Error()
  return {orders:r.orders}
}
function useRead<T extends Partial<Timed> & object>(read:StorefrontRead,load:(source:StorefrontRead)=>Promise<T>){
  const [revision,reload]=useState(0)
  const [state,set]=useState<{read:StorefrontRead;revision:number;result:T|null}>()
  useEffect(()=>{
    let active=true
    let stop:(()=>void)|undefined
    const refresh=()=>reload(n=>n+1)
    const resume=()=>{if(!document.hidden)refresh()}
    document.addEventListener("visibilitychange",resume)
    window.addEventListener("pageshow",refresh)
    void load(read).then(result=>{
      if(!active)return
      if(result.until!==undefined&&result.now!==undefined){
        if(result.until<=result.now)throw Error()
        const clock=clockFor({now:result.now}),until=result.until
        stop=clock.subscribe(()=>{if(clock.read()>=until)refresh()})
      }
      set({read,revision,result})
    }).catch(()=>{if(active)set({read,revision,result:null})})
    return ()=>{
      active=false
      stop?.()
      document.removeEventListener("visibilitychange",resume)
      window.removeEventListener("pageshow",refresh)
    }
  },[read,revision,load])
  return {revision,result:state?.read===read&&state.revision===revision?state.result:undefined,reload:()=>reload(n=>n+1)}
}
function Wait({failed,retry}:{failed:boolean;retry:()=>void}){
  const {t}=useLanguage()
  return <section className="mx-auto max-w-3xl px-4 py-6" role="status">
    {failed?<>{t("Unavailable","暂不可用")} <button type="button" onClick={retry} className="ud-link">{t("Retry","重试")}</button></>:t("Loading...","加载中…")}
  </section>
}
export function SnapshotCatalog({read,children}:Props & {children:(data:ProjectedCatalog)=>ReactNode}){
  const {result,reload}=useRead(read,catalog)
  return result?children(result.data):<Wait failed={result===null} retry={reload}/>
}
export function SnapshotOrders({read}:Props){
  const {result,reload}=useRead(read,history)
  return result?<section className="mx-auto max-w-3xl px-4 py-6"><BuyerHistory orders={result.orders}/></section>:
    <Wait failed={result===null} retry={reload}/>
}
export function DetailEntry({read,peer,children}:{read?:StorefrontRead;peer:boolean;children:ReactNode}){
  const {search}=useLocation()
  const navigate=useNavigate()
  if(read)return <SnapshotDetail read={read} peer={peer}/>
  if(new URLSearchParams(search).has(versionParam))return <Wait failed retry={()=>navigate("/")}/>
  return children
}
function SnapshotDetail({read,peer}:Props & {peer:boolean}){
  const {id,chatId}=useParams(),{search}=useLocation()
  const key=selectionFor(peer?chatId:id,search)
  const navigate=useNavigate()
  return key?<VersionedDetail key={JSON.stringify([peer,key])} read={read} peer={peer} selection={key}/>:
    <Wait failed retry={()=>navigate("/")}/>
}
function VersionedDetail({read,peer,selection}:Props & {peer:boolean;selection:Selection}){
  const navigate=useNavigate(),{language,t}=useLanguage(),copy=usernameCopy(language)
  // The keyed parent remounts the detail on product, version or route changes.
  const [load]=useState(()=>async (source:StorefrontRead)=>{
    const {item,now}=await readItem(source,selection,peer)
    return {item,now,until:item.nano===null?undefined:item.observation?.validUntil}
  })
  const {result,reload,revision}=useRead(read,load)
  const [intent,setIntent]=useState<{read:StorefrontRead;previous:DisplayItem;revision:number}>()
  if(!result||result.item.nano===null)return <Wait failed={result!==undefined} retry={reload}/>
  const pending=intent?.read===read&&intent.revision===revision
  const confirmed=pending&&samePrice(intent.previous,result.item)
  const {item,now}=result,{row}=item
  const category=row.kind==="phone_number"?"number":row.kind==="username"||row.kind==="gift"?row.kind:"offchain"
  const back=()=>navigate(-1)
  if(confirmed)return <CheckoutConfirm item={item} back={<button type="button" className="mb-4 inline-flex items-center gap-2 text-sm font-semibold text-[#53c8ff] hover:underline"
    onClick={()=>setIntent(undefined)}><BackArrow/>{copy("back")}</button>}/>
  const view:CollectibleView={
    productId:row.productId,version:row.version,now,verified:false,history:[],watching:false,
    permissions:{trade:false,contact:false,watch:false,share:false,offer:false},act:()=>{},
    state:{kind:"sale",amount:result.item.nano,fixed:row.priceMode==="fixed_gram",acceptOffers:false},
    peer:row.kind==="channel"||row.kind==="group"?{kind:row.kind,status:"sale",ownership:"unknown",plainShare:false}:undefined
  }
  return <><DetailCategories category={category}/>
    {pending&&!confirmed&&<p role="status" className="mx-auto max-w-3xl text-amber-200">{t("Price changed. Review the new amount.","价格已变化，请重新核对金额。")}</p>}
    <CollectibleDetail view={view} kind={row.kind} back={back}
      handle={row.kind==="username"?row.title.replace(/^@/,"").replace(/\.t\.me$/,""):titleFor(row)}
      review={()=>{setIntent({read,previous:item,revision:revision+1});reload()}}/>
  </>
}
