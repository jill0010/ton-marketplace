import {useLayoutEffect,useRef} from "react"
import {useNavigate} from "react-router-dom"
import {useLanguage} from "../lib/useLanguage"
import {useMarketPhone} from "../hooks/useMarketPhone"
import type {ProductType} from "../types/product"

export type HomeCategory = ProductType | "offchain"

const MARKET_CATEGORIES = [
  {type:"offchain",en:"Off-chain Assets",zh:"未上链资产"},
  {type:"username",en:"Collectible Usernames",zh:"收藏用户名"},
  {type:"number",en:"Collectible Numbers",zh:"收藏号码"},
  {type:"gift",en:"Collectible Gifts",zh:"收藏礼物"},
] as const

const compactNames={
  en:["Off-chain Assets","Usernames","Numbers","Gifts"],
  zh:["未上链资产","用户名","号码","礼物"],
  "zh-TW":["未上鏈資產","用戶名","號碼","禮物"],
  ru:["Вне блокчейна","Имена","Номера","Подарки"],
  ja:["オフチェーン","ユーザー名","番号","ギフト"],
  fr:["Hors chaîne","Pseudos","Numéros","Cadeaux"],
  es:["Fuera de cadena","Alias","Números","Regalos"],
  ar:["خارج السلسلة","المعرّفات","الأرقام","الهدايا"]
} as const

// Narrow phones still expose the complete category name to assistive technology.
const narrowOffchain: Partial<Record<keyof typeof compactNames,string>> = {
  en:"Off-chain",ru:"Офчейн",es:"Off-chain"
}

export function MarketCategories({selectedType,selectCategory,countText}:{
  market?:boolean;selectedType:HomeCategory|null;selectCategory:(type:HomeCategory)=>void
  countText?:(type:HomeCategory)=>string
}){
  const {language,t}=useLanguage()
  const phone=useMarketPhone()
  const narrowLabel=phone?narrowOffchain[language]:undefined
  const categories=useRef<HTMLDivElement>(null)
  // Fit the widest translated label once for the entire row. Never scale a hit target.
  useLayoutEffect(()=>{
    const row=categories.current
    if(!phone||!row)return
    const labels=Array.from(row.querySelectorAll<HTMLElement>("button > span:first-child"))
    const fit=()=>{
      row.style.removeProperty("--category-size")
      row.removeAttribute("data-narrow")
      const available=row.getBoundingClientRect().width/4-6
      if(available<=0||!labels.length)return
      const size=parseFloat(getComputedStyle(labels[0]).fontSize)
      const fitSize=()=>size*available/Math.max(...labels.map(label=>label.getBoundingClientRect().width))
      let shared=fitSize()
      if(narrowLabel&&shared<10.5){
        row.setAttribute("data-narrow","")
        shared=fitSize()
      }
      if(shared<size)row.style.setProperty("--category-size",Math.floor(shared*10)/10+"px")
    }
    fit()
    const observer=new ResizeObserver(fit)
    observer.observe(row)
    document.fonts.addEventListener("loadingdone",fit)
    return ()=>{
      observer.disconnect()
      document.fonts.removeEventListener("loadingdone",fit)
      row.style.removeProperty("--category-size")
      row.removeAttribute("data-narrow")
    }
  },[phone,language,narrowLabel])
  return (
    <div ref={categories} className="asset-categories grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {MARKET_CATEGORIES.map((category,index) => {
        const isOffchain = category.type === "offchain"
        const fullName = t(category.en,category.zh)
        const smallName = isOffchain ? narrowLabel : undefined
        const isSelected = selectedType === category.type
        return (
          <button
            key={category.type}
            type="button"
            aria-pressed={isSelected}
            aria-label={smallName?fullName:undefined}
            onClick={() => selectCategory(category.type)}
            className={`rounded-2xl border border-white/20 bg-white/[0.06] p-5 text-left text-white transition hover:border-white/40 ${isSelected ? "border-white/50 bg-white/10" : ""}`}
          >
            <span className="font-medium">
              <><span className="category-full">{fullName}</span>
                <b className="category-short">{compactNames[language][index]}</b></>
              {smallName&&<b className="category-narrow">{smallName}</b>}
            </span>
            {countText&&<span className="mt-2 block text-xs text-zinc-500">{countText(category.type)}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function DetailCategories({category}:{category:HomeCategory}){
  const phone=useMarketPhone()
  const go=useNavigate()
  return phone?<div className="market-home ud-tabs">
    <MarketCategories selectedType={category} selectCategory={next=>go("/?category="+next)}/>
  </div>:null
}
