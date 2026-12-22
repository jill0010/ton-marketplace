import {useState,useEffect,useRef,type CSSProperties} from "react"
import {createRoot} from "react-dom/client"
import {catalogView,gram,titleFor,type Catalog,type DisplayItem,type OrderSummary} from "../../src/lib/unified-storefront"
import {SORT_LABELS,SORT_OPTIONS,type CatalogSort} from "../../src/lib/catalog"
import {GramTokenMark} from "../../src/components/GramTokenMark"
import {Artwork,colors,Icon,type Art} from "./Artwork"
import {route,categories} from "./routes"
import "./owner.css"

declare const FIXTURES:{catalog:Catalog&{now:number};orders:OrderSummary[];art:Record<string,Art>;featured:string[];
  previews:Record<string,{version:number;extraNano:string;totalNano:string;reference:string}>}
const {catalog,orders,art,featured,previews}=FIXTURES
const names={all:"全部",username:"用户名",phone_number:"号码",gift:"礼物",channel:"频道",group:"群组",bot:"Bot"}
const states={awaiting:"待付款",review:"复核中",paid:"已付款",delivered:"已交付",refunded:"已退款",cancelled:"已取消"}
const titles={home:"首页",catalog:"商品列表",product:"商品详情",favorites:"我的收藏",confirm:"付款确认",orders:"我的订单",order:"订单详情",missing:"页面不存在"}
const all=catalogView(catalog,catalog.now,"all","","default")
const byId=new Map(all.map(x=>[x.row.productId,x]))
const date=(s:number)=>new Date(s*1000).toISOString().slice(0,10)
const paint=(id:string)=>{
  const [deep,mid,ice]=colors[art[id].tone]
  return {"--deep":deep,"--mid":mid,"--ice":ice} as CSSProperties
}
function Price({item}:{item:DisplayItem}){
  return <span className="price"><GramTokenMark className="gram"/>{item.nano===null?"暂无报价":gram(item.nano)} <small>GRAM</small></span>
}
function ArtPanel({id,prefix}:{id:string;prefix:string}){
  return <div className="stage" style={paint(id)}><Artwork art={art[id]} uid={prefix+id}/></div>
}
type Note={where:string;aspect:string;text:string;type:string}
function readNotes():Note[]{
  try {const data=JSON.parse(localStorage.getItem("freegment.w08.v1")||"[]")
    if(Array.isArray(data))return data.filter(n=>n&&[n.where,n.aspect,n.text,n.type].every(s=>typeof s==="string"))
  } catch { /* File URLs may not provide storage. */ }
  return []
}
function Review({scope,close}:{scope:string;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [notes,setNotes]=useState(readNotes)
  const [aspect,aspectTo]=useState("布局")
  const [type,typeTo]=useState("待修改")
  const [draft,setDraft]=useState("")
  const [status,statusTo]=useState("")
  useEffect(()=>{dialog.current?.showModal()},[])
  function save(next:Note[]){
    setNotes(next)
    try{localStorage.setItem("freegment.w08.v1",JSON.stringify(next));statusTo("已保存在本机，请导出后发回聊天。")}
    catch{statusTo("仅本次打开有效，关闭前请导出。")}
  }
  const exportText="Freegment · V1 设计反馈（尚未定稿）\n"+notes.map((n,i)=>
    (i+1)+". "+n.where+" · "+n.aspect+" · "+n.type+"\n"+n.text).join("\n\n")
  function download(){
    const a=document.createElement("a")
    a.href=URL.createObjectURL(new Blob(["\uFEFF"+exportText],{type:"text/plain;charset=utf-8"}))
    a.download="Freegment-V1-反馈.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  }
  return <dialog ref={dialog} onCancel={close} aria-label="设计反馈">
    <div className="row between"><h2>设计反馈</h2><button onClick={close} aria-label="关闭"><Icon name="close"/></button></div>
    <p>{scope} · V1</p>
    <div className="row"><select aria-label="设计维度" value={aspect} onChange={e=>aspectTo(e.target.value)}>
      {["布局","配色","图片","字体","交互","移动端","其他"].map(s=><option key={s}>{s}</option>)}</select>
      <select aria-label="意见类型" value={type} onChange={e=>typeTo(e.target.value)}>
        {["待修改","希望保留","优化建议"].map(s=><option key={s}>{s}</option>)}</select></div>
    <textarea placeholder="写下想保留或调整的细节…" value={draft} maxLength={1200} onChange={e=>setDraft(e.target.value)}/>
    <button className="primary wide" disabled={!draft.trim()} onClick={()=>{save([...notes,{where:scope,aspect,type,text:draft.trim()}]);setDraft("")}}>记录意见</button>
    <p role="status">{status||"仅在本机记录。请导出并发回聊天，由你最终确认设计。"}</p>
    {notes.map((n,i)=><div key={i} className="note"><button aria-label="移除意见" onClick={()=>save(notes.filter((_,k)=>k!==i))}><Icon name="close" size={16}/></button>
      <small>{n.where} · {n.aspect} · {n.type}</small><div>{n.text}</div></div>)}
    {notes.length>0&&<><button className="secondary wide" onClick={download}>导出全部反馈（{notes.length}）</button>
      <details><summary>查看可复制文本</summary><textarea readOnly value={exportText} onFocus={e=>e.target.select()}/></details></>}
  </dialog>
}
function App(){
  const [path,setPath]=useState(location.hash)
  const [phone,toggle]=useState(false)
  const [narrow,setNarrow]=useState(innerWidth<=700)
  const [review,setReview]=useState(false)
  const [favorites,fav]=useState<string[]>([])
  const [slide,slideTo]=useState(0)
  const [sort,sortTo]=useState<CatalogSort>("default")
  const [query,search]=useState("")
  const [orderFilter,filter]=useState("全部")
  const [origin,setOrigin]=useState("#/")
  const [only,select]=useState("all")
  useEffect(()=>{
    const update=()=>{setPath(location.hash);scrollTo(0,0)}
    const size=()=>setNarrow(innerWidth<=700)
    addEventListener("hashchange",update);addEventListener("resize",size)
    return ()=>{removeEventListener("hashchange",update);removeEventListener("resize",size)}
  },[])
  const {page,category,id}=route(path)
  const compact=narrow||phone
  const item=byId.get(id)
  const order=orders.find(o=>o.orderId===id)
  const featuredItem=byId.get(featured[slide])!
  const current=featuredItem.row.productId
  const rows=catalogView(catalog,catalog.now,category,query,sort)
    .filter(x=>page!=="favorites"||favorites.includes(x.row.productId))
    .filter(x=>only==="all"||x.row.priceMode===only)
  function go(to:string){
    if(location.hash!=="#"+to) location.hash=to
    else scrollTo(0,0)
  }
  const nav=[["/","home","商城首页"],["/catalog","catalog","全部商品"],["/favorites","heart","我的收藏"],["/orders","orders","我的订单"]]
  const links=nav.map(([to,icon,label])=><button key={to} className={
    (page==="favorites"?icon==="heart":page==="order"||page==="orders"?icon==="orders":page==="home"?icon==="home":icon==="catalog")?"active":""}
    onClick={()=>{search("");select("all");go(to)}}><Icon name={icon} size={18}/>{label}</button>)
  const back=(to:string,text:string)=><button className="back" onClick={()=>go(to)}><Icon name="back" size={16}/>{text}</button>
  function heart(key:string){
    const liked=favorites.includes(key)
    return <button className={"like "+(liked?"liked":"")} aria-label={liked?"取消收藏":"收藏商品"} aria-pressed={liked}
      onClick={()=>fav(liked?favorites.filter(x=>x!==key):[...favorites,key])}><Icon name="heart" size={18}/></button>
  }
  function open(key:string){setOrigin(path||"#/");go("/product/"+key)}
  const scope=(compact?"手机":"桌面")+" · "+titles[page]+(item?" · "+titleFor(item.row):category!=="all"?" · "+names[category]:"")
  function listing(){
    const home=page==="home"
    return <>
      {home&&<section className="hero" style={paint(current)} aria-label="精选藏品">
        <div className="sky"><i/><i/><i/></div>
        <div className="jewel"><Artwork art={art[current]} uid="banner"/></div>
        <div className="pitch">
          <span className="eyebrow"><Icon name="star" size={16}/> 本周精选</span>
          <h1>{featuredItem.row.title}</h1><Price item={featuredItem}/>
          <button className="heroButton" onClick={()=>open(current)}>查看详情 <Icon name="arrow" size={17}/></button>
        </div>
        <div className="dots">{featured.map((v,i)=><button key={v} aria-label={"精选 "+(i+1)} aria-pressed={i===slide} onClick={()=>slideTo(i)}/>)}</div>
        <div className="arrows">{[-1,1].map(i=><button key={i} aria-label={i===1?"下一件":"上一件"} onClick={()=>slideTo((slide+i+featured.length)%featured.length)}><Icon name={i===1?"next":"back"}/></button>)}</div>
      </section>}
      <section className="browse">
        <div className="row between heading"><h2>{home?"探索商品":page==="favorites"?"我的收藏":"全部商品"} <small>{rows.length}</small></h2>
          <label className="search"><Icon name="search"/><input type="search" placeholder="搜索商品名称、号码或用户名" aria-label="搜索商品" value={query} onChange={e=>search(e.target.value)}/></label>
        </div>
        <div className="filters"><div className="categories">
          {categories.map(k=><button key={k} data-category={k} aria-pressed={category===k} onClick={()=>{
            const dest=page==="favorites"?"/favorites":"/catalog"
            go(dest+(k==="all"?"":"?category="+k))
          }}>{names[k]}</button>)}
        </div><div className="sorts">
          <label><select aria-label="定价方式" value={only} onChange={e=>select(e.target.value)}>
            <option value="all">全部定价</option><option value="fixed_gram">固定 GRAM</option><option value="anchored_usdt">USDT 锚定</option>
          </select><Icon name="down" size={15}/></label>
          <label><Icon name="sort" size={16}/><select aria-label="排序" value={sort} onChange={e=>sortTo(e.target.value as CatalogSort)}>
            {SORT_OPTIONS.map(k=><option key={k} value={k}>{k==="default"?"推荐排序":SORT_LABELS[k]}</option>)}
          </select><Icon name="down" size={15}/></label>
        </div></div>
        <div className="cards">{rows.map(x=>{
          const key=x.row.productId
          return <article key={key} className="card">
            <button className="open" onClick={()=>open(key)} aria-label={"查看 "+titleFor(x.row)}>
              <ArtPanel id={key} prefix="card"/>
              <div className="cardText"><small>{names[x.row.kind]}</small>
                <h3>{titleFor(x.row)}</h3><Price item={x}/>
                <span className="mode">{x.row.state!=="listed"?"仅展示":x.anchor?Number(x.anchor)+" USDT 锚定":"固定价格"}</span>
              </div>
            </button>{heart(key)}
          </article>
        })}</div>
        {!rows.length&&<div className="empty"><h3>{page==="favorites"&&!favorites.length?"还没有收藏的商品":"没有找到匹配的商品"}</h3>
          <button className="secondary" onClick={()=>{select("all");search("");go("/catalog")}}>浏览全部商品</button></div>}
      </section>
    </>
  }
  function detail(x:DisplayItem){
    const pay=page==="confirm"
    const p=previews[id]
    const ready=x.row.state==="listed"&&x.nano!==null&&p?.version===x.row.version&&BigInt(p.totalNano)===x.nano+BigInt(p.extraNano)
    if(pay&&!ready)return unavailable()
    return <>
      {pay?back("/product/"+id,"返回商品详情"):back(origin.slice(1),"返回商品列表")}
      <section className="detail">
        <ArtPanel id={id} prefix="detail"/>
        <div className="info">
          <div className="row between"><span className="eyebrow">{pay?"付款确认":names[x.row.kind]}</span>{heart(id)}</div>
          <h1>{titleFor(x.row)}</h1><Price item={x}/>
          {!pay&&<p>{x.row.description}</p>}
          <dl>
            <dt>商品分类</dt><dd>{names[x.row.kind]}</dd>
            <dt>定价方式</dt><dd>{x.anchor?Number(x.anchor)+" USDT 锚定":"固定 GRAM"}</dd>
            <dt>结算网络</dt><dd>TON · 模拟</dd>
            {pay?<><dt>收款地址</dt><dd>DEMO · 无效地址</dd>
              <dt>交易参考</dt><dd>{p.reference}</dd>
              <dt>额外预留</dt><dd>{gram(BigInt(p.extraNano))} GRAM</dd>
              <dt>转账合计</dt><dd className="total">{gram(BigInt(p.totalNano))} GRAM</dd></>:
              <><dt>上架日期</dt><dd>{date(x.row.listedAt)}</dd><dt>商品状态</dt><dd>{ready?"展示中":"仅展示，未开放交易"}</dd></>}
          </dl>
          {pay?<><p className="warning">仅展示模拟金额，网络费另计。不会创建订单或发起转账。</p>
            <button className="primary wide" disabled><Icon name="lock" size={17}/>付款未开放</button>
            <button className="link" onClick={()=>go("/orders")}>查看模拟订单 <Icon name="arrow" size={16}/></button></>:
            <button className="primary wide" disabled={!ready} onClick={()=>go("/confirm/"+id)}>{ready?"预览付款确认":"暂不可购买"}<Icon name="arrow" size={18}/></button>}
        </div>
      </section>
    </>
  }
  function purchases(){
    if(page==="order"&&!order)return unavailable()
    const list=order?[order]:orders.filter(o=>orderFilter==="全部"||states[o.state]===orderFilter)
    return <section className="orders">
      {order&&back("/orders","返回我的订单")}<h2>{order?"订单详情":"我的订单"}</h2>
      {!order&&<div className="categories">{["全部","已付款","已交付","复核中","已退款"].map(s=>
        <button key={s} aria-pressed={orderFilter===s} onClick={()=>filter(s)}>{s}</button>)}</div>}
      {list.map(o=>{
        const product=byId.get(o.productId)
        return <article className="purchase" key={o.orderId}>
          <div className="row between"><small>{date(o.createdAt)} · {o.orderId.slice(-8)}</small><b>{states[o.state]}</b></div>
          <div className="line">
            <ArtPanel id={o.productId} prefix="order"/>
            <div><h3>{product?titleFor(product.row):"历史商品"}</h3><span className="price">{gram(BigInt(o.grossNano))} <small>{o.currency}</small></span></div>
            {!order&&<button className="secondary" onClick={()=>go("/orders/"+o.orderId)}>订单详情</button>}
          </div>
          {order&&<><dl><dt>订单号</dt><dd>{o.orderId}</dd>{o.version!==null&&<><dt>商品版本</dt><dd>V{o.version}</dd></>}
            <dt>成交时商品价</dt><dd>{gram(BigInt(o.grossNano))} {o.currency}</dd></dl>
            <p>此处保留模拟订单成交时的价格，商品改价后不变。</p>
            {product&&<button className="secondary" onClick={()=>open(o.productId)}>查看当前商品</button>}</>}
        </article>
      })}
    </section>
  }
  function unavailable(){return <div className="empty">此页面暂不可用 {back("/","回到首页")}</div>}
  return <>
    <div className="reviewBar">
      <span><i/>V1 预览 <em>· 仅模拟数据</em></span>
      {!narrow&&<div className="switch">{[false,true].map(v=><button key={String(v)} aria-pressed={phone===v} onClick={()=>toggle(v)}>
        <Icon name={v?"phone":"screen"} size={15}/>{v?"手机":"桌面"}</button>)}</div>}
      <button className="feedback" onClick={()=>setReview(true)}><Icon name="feedback" size={16}/>设计反馈</button>
    </div>
    <div className={phone&&!narrow?"frame phone":"frame"}>
      <header><div className="wrap row between">
        <button className="logo" onClick={()=>{search("");select("all");go("/")}}><img src="/favicon.svg" alt=""/>Freegment</button>
        <nav>{links}</nav><span className="safe"><Icon name="lock" size={14}/>离线体验</span>
      </div></header>
      <main className="wrap">{page==="orders"||page==="order"?purchases():
        page==="product"||page==="confirm"?item?detail(item):unavailable():
        page==="missing"?unavailable():listing()}</main>
      <footer>Freegment　·　界面预览 V1　·　无真实交易</footer>
      {compact&&<nav className="bottom">{links}</nav>}
    </div>
    {review&&<Review scope={scope} close={()=>setReview(false)}/>}
  </>
}
createRoot(document.getElementById("app")!).render(<App/>)
