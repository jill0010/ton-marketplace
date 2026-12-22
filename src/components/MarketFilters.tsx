import {useEffect,useId,useLayoutEffect,useRef,useState} from "react"
import type {Language} from "../lib/language-context"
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
type Field=keyof MarketFilters
export function MarketFilterBar({category,value,onChange}:{
  category:MarketCategory;value:MarketFilters;onChange:(next:MarketFilters)=>void
}){
  const {t}=useLanguage()
  const labels={
    hot:useMarketTitle(category,"hot"),auction:t("On auction","拍卖中"),sold:t("Sold","已售出"),sale:t("For sale","出售中"),
    recommended:t("Sort by","排序"),high:t("Price high to low","价格从高到低"),
    low:t("Price low to high","价格从低到高"),recent:t("Recently listed","最近上架"),
    ending:t("Ending soon","即将结束"),include:t("Include 4","含4"),exclude:t("Exclude 4","不含4")
  }
  const desc={digits:t("Number filter","号码筛选"),status:t("Listing status","商品状态"),sort:t("Sort by","排序")}
  const options={digits:["include","exclude"],status:statuses,sort:sorts} as const
  const fields:Field[]=category==="number"?["digits","status","sort"]:["status","sort"]
  return <ChoiceBar fields={fields} value={value} labels={labels} desc={desc} options={options}
    choose={(field,key)=>{
      if(field==="status")onChange(selectStatus(value,key as MarketFilters["status"]))
      else onChange({...value,[field]:key})
    }}/>
}

const languages:Record<Language,string>={
  en:"English",ru:"Русский",ja:"日本語",fr:"Français",es:"Español",zh:"简体中文","zh-TW":"繁體中文",ar:"العربية"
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

function ChoiceBar<F extends string,K extends string>({fields,value,labels,desc,options,choose,trigger}:{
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
        aria-controls={active===field?id+field:undefined} title={desc[field]}
        onClick={()=>open(active===field?null:field)}>
        {trigger??<span>{labels[value[field]]}</span>}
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
