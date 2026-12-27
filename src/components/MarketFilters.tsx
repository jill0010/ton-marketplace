import {useEffect,useId,useLayoutEffect,useRef,useState} from "react"
import type {Language} from "../lib/language-context"
import {marketLanguages as languages} from "../lib/market-language"
import type {KeyboardEvent,ReactNode} from "react"
import {useLanguage} from "../lib/useLanguage"
import {selectStatus,sorts,statuses,type MarketCategory,type MarketFilters} from "../lib/market-filters"
import "./market-filters.css"

const hot={
  username:["Hot Usernames","热门用户名"],number:["Hot Numbers","热门号码"],
  gift:["Hot Gifts","热门礼物"],offchain:["Hot Assets","热门资产"]
} as const
export function useMarketTitle(category:MarketCategory,status:MarketFilters["status"]){
  const {t}=useLanguage()
  const [en,zh]=hot[category]
  if(status==="hot")return t(en,zh)
  return status==="auction"?t("On auction","拍卖中"):status==="sold"?t("Sold","已售出"):t("For sale","出售中")
}
// Only the mobile triggers may abbreviate. Menu options, title and accessible
// names keep their complete text, and the selected keys remain unchanged.
const shortLabels={
  en:{hot:"Hot",recommended:"Sort",high:"Price ↓",low:"Price ↑",recent:"Newest",ending:"Ending",auction:"Auction"},
  ru:{hot:"Топ",recommended:"Порядок",high:"Цена ↓",low:"Цена ↑",recent:"Новые",ending:"Истекают",auction:"Аукцион"},
  ja:{hot:"人気",recommended:"ソート",high:"価格 ↓",low:"価格 ↑",ending:"終了間近",auction:"競売中"},
  fr:{hot:"Top",recommended:"Trier",high:"Prix ↓",low:"Prix ↑",recent:"Récents",ending:"Fin proche",auction:"Enchères"},
  es:{hot:"Top",recommended:"Orden",high:"Precio ↓",low:"Precio ↑",recent:"Recientes",ending:"Finalizan",auction:"Subasta"},
  ar:{hot:"الرائجة",recommended:"ترتيب",high:"السعر ↓",low:"السعر ↑",recent:"الأحدث",ending:"تنتهي قريبًا",include:"يشمل 4",exclude:"بدون 4"},
  zh:{high:"价格 ↓",low:"价格 ↑"},"zh-TW":{high:"價格 ↓",low:"價格 ↑"}
} satisfies Record<Language,Partial<Record<MarketFilters[keyof MarketFilters],string>>>

export function FilterCaption({full,short}:{full:string;short?:string}){
  return short&&short!==full?<span className="mf-caption">
    <span>{full}</span><span aria-hidden="true">{short}</span>
  </span>:<span>{full}</span>
}

// Measure only the active mobile toolbar. The same digit selector can be
// placed by search without maintaining a second filter state.
export function usePhoneFilterFit(category:"number"|"offchain"|null,filters:MarketFilters){
  const root=useRef<HTMLDivElement>(null)
  const {t}=useLanguage()
  const [separate,setSeparate]=useState(false)
  useLayoutEffect(()=>{
    const home=root.current
    if(!category||!home)return
    const row=home.querySelector<HTMLElement>(category==="number"?".number-tools":".asset-toolbar")
    const bar=row?.querySelector<HTMLElement>(".market-filters")
    if(!row||!bar)return
    const fit=()=>{
      const available=row.clientWidth
      if(!available)return
      const controls=Array.from(home.querySelectorAll<HTMLElement>(".number-tools h2,.asset-toolbar [role=group] button,.market-filters [data-filter]"))
      const fits=(mode:string,omitDigits=false)=>{
        home.dataset.toolFit=mode
        const items=omitDigits?controls.filter(el=>el.dataset.filter!=="digits"):controls
        const gap=parseFloat(getComputedStyle(bar).columnGap)
        const width=items.reduce((n,el)=>n+el.getBoundingClientRect().width,0)
        return width+gap*(items.length-2)+parseFloat(getComputedStyle(row).columnGap)<=available-.5
      }
      const modes=["regular","slim","dense","brief","tight"]
      const fullRow=modes.some(mode=>fits(mode))
      const split=category==="number"&&!fullRow
      if(!fullRow&&!(split&&modes.some(mode=>fits(mode,true))))home.dataset.toolFit="wrap"
      setSeparate(split)
    }
    fit()
    let width=row.clientWidth
    const observer=new ResizeObserver(()=>{
      if(row.clientWidth===width)return
      width=row.clientWidth
      fit()
    })
    observer.observe(row)
    document.fonts.addEventListener("loadingdone",fit)
    return ()=>{observer.disconnect();document.fonts.removeEventListener("loadingdone",fit);delete home.dataset.toolFit}
  },[category,filters,t,separate])
  return {root,split:category==="number"&&separate}
}

type Field=keyof MarketFilters
export function MarketFilterBar({category,value,onChange,part,mobile}:{
  part?:"digits"|"pair";mobile?:boolean
  category:MarketCategory;value:MarketFilters;onChange:(next:MarketFilters)=>void
}){
  const {t,language}=useLanguage()
  const labels={
    hot:useMarketTitle(category,"hot"),auction:t("On auction","拍卖中"),sold:t("Sold","已售出"),sale:t("For sale","出售中"),
    recommended:t("Sort by","排序"),high:t("Price high to low","价格从高到低"),
    low:t("Price low to high","价格从低到高"),recent:t("Recently listed","最近上架"),
    ending:t("Ending soon","即将结束"),include:t("Include 4","含4"),exclude:t("Exclude 4","不含4")
  }
  const desc={digits:t("Number filter","号码筛选"),status:t("Listing status","商品状态"),sort:t("Sort by","排序")}
  const options={digits:["include","exclude"],status:statuses,sort:sorts} as const
  const fields:Field[]=part==="digits"?["digits"]:category==="number"&&part!=="pair"?["digits","status","sort"]:["status","sort"]
  const brief=category==="number"&&language==="en"?{...shortLabels.en,hot:labels.hot,recommended:labels.recommended}:shortLabels[language]
  return <ChoiceBar brief={mobile?brief:undefined} fields={fields} value={value} labels={labels} desc={desc} options={options}
    choose={(field,key)=>{
      if(field==="status")onChange(selectStatus(value,key as MarketFilters["status"]))
      else onChange({...value,[field]:key})
    }}/>
}

export function LanguageMenu(){
  const {t,language,setLanguage}=useLanguage()
  const code=language==="zh"?"CN":language.toUpperCase()
  return <ChoiceBar fields={["language"]} labels={languages} desc={{language:t("Select language","选择语言")}}
    options={{language:Object.keys(languages) as Language[]}} value={{language}} choose={(_,key)=>setLanguage(key)}
    trigger={<>
      <svg className="language-globe" width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.6" ry="10"/>
        <path d="M2 12h20M4.4 5.5Q12 10 19.6 5.5M4.4 18.5Q12 14 19.6 18.5"/>
      </svg>
      <span dir="ltr" translate="no">{code}</span>
    </>}/>
}

function ChoiceBar<F extends string,K extends string>({fields,value,labels,desc,options,choose,trigger,brief}:{
  brief?:Partial<Record<K,string>>
  fields:F[]; value:Record<F,K>; labels:Record<K,string>; desc:Record<F,string>
  options:Record<F,readonly K[]>; choose:(field:F,key:K)=>void; trigger?:ReactNode
}){
  const id=useId()
  const root=useRef<HTMLDivElement>(null)
  const [active,open]=useState<F|null>(null)
  function close(){
    root.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus({preventScroll:true})
    open(null)
  }
  useEffect(()=>{
    if(!active)return
    const outside=(event:Event)=>{if(!root.current?.contains(event.target as Node))open(null)}
    document.addEventListener("pointerdown",outside)
    document.addEventListener("focusin",outside)
    return ()=>{
      document.removeEventListener("pointerdown",outside)
      document.removeEventListener("focusin",outside)
    }
  },[active])
  useLayoutEffect(()=>{
    const menu=root.current?.querySelector<HTMLElement>('[role=menu]')
    if(!menu)return
    const place=()=>{
      menu.style.transform=""
      menu.removeAttribute("data-above")
      const r=menu.getBoundingClientRect()
      const dx=Math.max(8-r.left,Math.min(0,document.documentElement.clientWidth-8-r.right))
      menu.style.transform="translateX("+dx+"px)"
      if(r.bottom>innerHeight-8 && r.top>r.height+56)menu.dataset.above="true"
    }
    place()
    const focus=menu.querySelector<HTMLButtonElement>('[aria-checked=true]')??menu.querySelector<HTMLButtonElement>('[role=menuitemradio]')
    focus?.focus({preventScroll:true})
    window.addEventListener("resize",place)
    return ()=>window.removeEventListener("resize",place)
  },[active])
  function control(e:KeyboardEvent,field:F){
    if(e.key==="Escape"&&active){e.preventDefault();close();return}
    if(e.key==="Tab"){open(null);return}
    if(!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return
    e.preventDefault()
    if(active!==field){open(field);return}
    const items=Array.from(root.current!.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'))
    const at=items.findIndex(item=>item===document.activeElement)
    const next=e.key==="Home"?0:e.key==="End"?items.length-1:(at+(e.key==="ArrowUp"?-1:1)+items.length)%items.length
    items[next]?.focus()
  }
  return <div className={trigger?"market-filters market-language":"market-filters"} ref={root}>
    {fields.map(field=><div key={field} className="mf-field" onKeyDown={e=>control(e,field)}>
      <button type="button" data-filter={field} aria-haspopup="menu" aria-expanded={active===field}
        aria-label={brief?labels[value[field]]:undefined} aria-controls={active===field?id+field:undefined} title={desc[field]}
        onClick={()=>open(active===field?null:field)}>
        {trigger??<FilterCaption full={labels[value[field]]} short={brief?.[value[field]]}/>}
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1.5 5l5.5 5 5.5-5"/></svg>
      </button>
      {active===field&&<div role="menu" id={id+field} aria-label={desc[field]}>
        {options[field].map(key=><button key={key} type="button" role="menuitemradio" tabIndex={-1}
          aria-checked={value[field]===key} onClick={()=>{
            choose(field,key)
            close()
          }}>
          <span dir={trigger?"auto":undefined}>{labels[key]}</span>
          {value[field]===key&&<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8l4 4 8-8"/></svg>}
        </button>)}
      </div>}
    </div>)}
  </div>
}
