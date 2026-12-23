import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { LanguageContext } from "../../src/lib/language-context"
import { UnifiedStorefront } from "../../src/components/UnifiedStorefront"
import { OffchainMarketFrame } from "../../src/components/OffchainMarketFrame"
import { PeerFields, Price } from "../../src/components/UsernameDetail"
import { displayNano, publicPeerHandle } from "../../src/lib/username-view"
import { kinds, catalogView, publicListing, customerListing, matchesPreview,
  type Listing, type Catalog, type Selection, type Preview } from "../../src/lib/unified-storefront"
import "../../src/index.css"

const check=(ok:unknown,msg:string)=>{if(!ok) throw Error(msg)}
const get=(q:string)=>{
  const element=document.querySelector<HTMLElement>(q)
  if(!element) throw Error("Missing "+q)
  return element
}
const click=(q:string)=>flushSync(()=>get(q).click())
const card=(id:string)=>'[data-item="'+id+'"]'
const rate={micros:"3000000",observedAt:90,validUntil:120}
const titles=["@sample","+88812345678","Gift","Channel","Group","Bot"]
const items=kinds.flatMap((kind,i)=>{
  const base={version:2,listedAt:80+i,state:"listed" as const}
  const title=titles[i],description="@sample"
  const key={...base,productId:"a"+i}
  const customer=customerListing(key,
    kind==="channel"||kind==="group"||kind==="bot" ?
    {chat_type:kind==="group"?"supergroup":kind,title,username:"sample",price_nano:"2000000000",
      ownership_verified:true,reserved:false} :
    {type:kind==="phone_number"?"number":kind,title,subtitle:description,status:"listed",
      priceTonExact:"2.000000000",productMetadata:i===0?{chain_version:"v4-mainnet",v4_anchor_micros:"1000000"}:{}})
  const source={...base,kind,title,description,productId:"b"+i,privateEvidence:"never-render",
    priceMode:i===0?"anchored_usdt" as const:"fixed_gram" as const,priceUnits:i===0?"1000000":"2000000000"}
  const official=publicListing(source)
  check(!("privateEvidence" in official),"private field")
  return [customer,official]
})
const catalog={items,rate}
function preview(key:Selection):Preview {
  check(Object.keys(key).sort().join()==="productId,version","client route input")
  const extraNano=/^a[012]$/.test(key.productId)?"200000000":"0"
  const grossNano=key.productId.endsWith("0")?"333333334":"2000000000"
  return {...key,orderId:"test-"+key.productId,currency:"GRAM",network:"TON mainnet",
    recipient:"0:"+(key.productId.startsWith("a")?"a":"b").repeat(64),reference:"TEST:"+key.productId,
    grossNano,extraNano,totalNano:String(BigInt(grossNano)+BigInt(extraNano)),issuedAt:100,expiresAt:115}
}
function shape(q:string) {
  const el=get(q)
  check(document.documentElement.scrollWidth<=innerWidth,"overflow "+q)
  check(!/托管|直收|官方|escrow|never-render/i.test(document.body.innerText),"route leak")
  check(!/USDT|1\.000000\b/.test(document.body.innerText),"private pricing display")
  return [el.getBoundingClientRect().width,...[el,...el.querySelectorAll("*")].map(n=>n.tagName+"."+n.className)].join("|")
}
function run(){
  let root=createRoot(get("#root"))
  const handle=publicPeerHandle("channel","Channel_42")!
  flushSync(()=>root.render(
    <LanguageContext.Provider value={{language:"en",setLanguage:()=>{},t:en=>en}}>
      <OffchainMarketFrame variant="offchain" mobile={innerWidth<768} goBack={()=>{}} backText="Back"
        title={handle} status={null} subscribe={null} countdown={null} auxiliary={null} history={null}
        fields={<PeerFields peer={{kind:"channel",ownership:"unknown",status:"sale",plainShare:true}} handle={handle}/>}
        price={<Price amount={displayNano("9007199254.740993001")!} unit/>}
        actions={<details><summary>Prepare purchase</summary></details>}/>
    </LanguageContext.Provider>))
  check(get(".ud-fields bdi").innerText==="@Channel_42","public handle")
  check(get(".ud-fields").innerText.includes("Unknown")&&get("[data-proof]").innerText==="Unverified","no invented proof or count")
  check(get(".ud-value").textContent==="9,007,199,254.740993001 GRAM","exact long amount")
  const warning=get('.ud-actions [role="status"]')
  check(warning.offsetHeight>0&&warning.innerText.includes("Payment and delivery are disabled. Do not transfer funds or ownership."),"visible transfer warning")
  click(".ud-actions summary")
  check(warning.offsetHeight>0,"warning while preparing")
  const render=(data:Catalog=catalog,now=100,read=preview,history=false)=>flushSync(()=>root.render(
    <LanguageContext.Provider value={{language:"zh",setLanguage:()=>{},t:(_,zh)=>zh}}>
      <UnifiedStorefront catalog={data} now={now} preview={read} orders={history?[
        {orderId:"prior-order",productId:"sold",version:1,createdAt:50,grossNano:"3000000001",currency:"GRAM",state:"paid"}
      ]:undefined}/>
    </LanguageContext.Provider>))
  render()
  check(document.querySelectorAll("[data-item]").length===12,"mixed catalog")
  const width=get(card("a0")).getBoundingClientRect().width
  check(innerWidth<640 ? width>innerWidth*0.8 : width<innerWidth/3,"responsive grid "+width)
  for(const [i,kind] of kinds.entries()){
    click('[data-kind="'+kind+'"]')
    check(document.querySelectorAll("[data-item]").length===2,"same category "+kind)
    const layouts=items.slice(i*2,i*2+2).map(({productId:id,version})=>{
      const expected=preview({productId:id,version})
      const steps=[shape(card(id))]
      click(card(id))
      steps.push(shape("article"))
      check(get("article").dataset.asset===kind && !!get("h1").innerText,"detail identity")
      check(get('[aria-label="价格"]').innerText.includes("出售价格") &&
        get('[aria-label="资产资料"]').innerText.includes("资产资料") &&
        get('[aria-label="所有权历史"]').innerText.includes("本站可信交易历史"),"off-chain frame")
      const box=(s:string)=>get(s).getBoundingClientRect()
      const price=box('[aria-label="价格"]'),info=box('[aria-label="资产资料"]'),action=box('[aria-label="交易操作"]')
      check(innerWidth<640?price.bottom<=action.top && action.bottom<=info.top:
        price.right<=info.left && price.top===info.top && price.bottom<=action.top,"detail placement")
      click("[data-preview]")
      steps.push(shape("article"))
      check(get("h1").innerText==="付款确认" && get("[data-payment]").matches(":disabled"),"payment hold")
      const fields=[...document.querySelectorAll("dd")].map(n=>n.textContent)
      const total=i===0?(id==="a0"?"0.533333334":"0.333333334"):(expected.extraNano==="0"?"2":"2.2")
      for(const field of [expected.orderId,expected.network,expected.recipient,expected.reference,
        total+" GRAM",expected.extraNano==="0"?"0 GRAM":"0.2 GRAM"]) check(fields.includes(field),"missing "+field)
      if(!i) check(get("article").innerText.includes("0.333333334 GRAM"),"converted price")
      click("[data-order]")
      steps.push(shape("article"))
      check(get("h1").innerText==="订单预览" && get("article").innerText.includes(expected.orderId),"order")
      click("[data-list]")
      return steps.join("/")
    })
    check(layouts[0]===layouts[1],"different layouts "+kind)
  }
  click('[data-kind="all"]')
  flushSync(()=>{
    const input=get("input") as HTMLInputElement
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"gIfT")
    input.dispatchEvent(new Event("input",{bubbles:true}))
  })
  check(document.querySelectorAll("[data-item]").length===2 && !!get(card("b2")),"search")
  flushSync(()=>root.unmount())
  root=createRoot(get("#root"))
  render()
  flushSync(()=>{
    const select=get("select") as HTMLSelectElement
    select.value="price-desc"
    select.dispatchEvent(new Event("change",{bubbles:true}))
  })
  check(get("[data-item]").dataset.item==="a1","price sort")
  click(card("b0"));click("[data-preview]");render(catalog,115)
  check(!!get("[role=alert]") && !document.querySelector("dd"),"expired preview")
  click("[data-list]")
  render({items,rate:null});click(card("a0"))
  check(get("[data-preview]").matches(":disabled"),"no rate")
  click("[data-list]")
  render(catalog,100,key=>({...preview(key),totalNano:"1"}))
  click(card("a1"));click("[data-preview]")
  check(!!get("[role=alert]") && !document.querySelector("dd"),"mismatched total")
  render({items:items.map(r=>({...r,version:3})),rate})
  check(!document.querySelector("[data-preview]"),"stale version")
  click("[data-list]")
  const changed=(state:Listing["state"])=>({items:items.map(r=>({...r,state})),rate})
  render(changed("delisted"))
  check(!document.querySelector("[data-item]"),"delisted")
  render(changed("unavailable"));click(card("b5"))
  check(get("[data-preview]").matches(":disabled"),"unverified bot")
  const projected=catalogView(catalog,100,"all","","price-asc")[0]
  const valid=preview({productId:"a0",version:2})
  for(const delta of [{productId:"b0"},{version:1},{grossNano:"10"},{recipient:"bad"},{expiresAt:121}]){
    check(!matchesPreview(projected,{...valid,...delta},100),"mismatched preview")
  }
  const reprice=catalogView({items,rate:{...rate,micros:"2000000"}},101,"all","","newest")
  check(reprice[0].row.kind==="bot" && reprice.at(-1)?.nano===500000000n,"live reprice")
  check(catalogView(catalog,120,"all","","default")[0].nano===null,"expired rate")
  click("[data-list]")
  render({items:[],rate:null},100,preview,true)
  click("[data-history] > summary")
  click("[data-history] details summary")
  check(get("[data-history]").innerText.includes("3.000000001 GRAM") &&
    get("[data-history]").innerText.includes("sold") && !document.querySelector("[data-payment]"),"snapshot without listing")
  render()
  check(!document.querySelector("[data-history]") && !document.body.innerText.includes("prior-order"),"buyer clear")
  document.body.dataset.result="PASS-12-"+(innerWidth<640?"mobile":innerWidth>=1024?"desktop":"unexpected")
}
try {run()} catch(error) {document.body.dataset.error=String(error)}
