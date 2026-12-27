import {useEffect,useState} from "react"
import {Link} from "react-router-dom"
import {useLanguage} from "../lib/useLanguage"
import {auctionRequest,type AuctionRow} from "../lib/nftAuction"
import {auctionTon} from "../../supabase/functions/_shared/nft-auction-terms.ts"
import {AuctionCountdown,useAuctionRecheck} from "../pages/AuctionPage"
export function TopAuctions(){
 const {t}=useLanguage(),[rows,setRows]=useState<AuctionRow[]>([]),[error,setError]=useState(false),[loading,setLoading]=useState(true),[kind,setKind]=useState("all")
 const recheck=useAuctionRecheck(rows)
 useEffect(()=>{let live=true,serial=0;setLoading(true);setRows([]);const refresh=async()=>{const request=++serial;try{const r=await auctionRequest({action:"catalog",filter:"live",kind});if(live&&request===serial){setRows(Array.isArray(r.items)?r.items:[]);setError(false)}}catch{if(live&&request===serial){setError(true);setRows([])}}finally{if(live&&request===serial)setLoading(false)}};recheck.current=refresh;void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>{live=false;recheck.current=null;clearInterval(timer)}},[kind,recheck])
 const items=rows.filter(r=>["waiting_bid","active"].includes(r.state)&&(kind==="all"||r.asset_type===kind)).sort((a,b)=>{const x=BigInt(a.highest_nano??a.opening_nano),y=BigInt(b.highest_nano??b.opening_nano);return x>y?-1:x<y?1:a.id.localeCompare(b.id)}).slice(0,12)
 return <section id="top-auctions" className="scroll-mt-24 space-y-4 border-t border-white/10 pt-6">
 <h2 className="text-xl font-semibold text-white">{t("Top Auctions","热门拍卖")}</h2>
 <div className="flex flex-wrap gap-2">{[["all",t("All","全部")],["username",t("Usernames","用户名")],["phone_number",t("Numbers","号码")],["gift",t("Gifts","礼物")]].map(([value,label])=><button key={value} aria-pressed={kind===value} onClick={()=>setKind(value)} className={"rounded-lg border px-3 py-2 text-sm "+(kind===value?"border-sky-400 text-sky-300":"border-white/10 text-zinc-400")}>{label}</button>)}</div>
 {loading?<p className="text-sm text-zinc-400">{t("Loading…","加载中…")}</p>:error?<p className="text-sm text-zinc-400">{t("Auction service unavailable.","拍卖服务暂不可用。")}</p>:!items.length?<p className="text-sm text-zinc-400">{t("No published auctions yet.","暂无已公开拍卖。")}</p>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.map(r=><Link key={r.id} to={"/auction/"+r.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 hover:border-sky-400/50"><p className="break-all font-semibold text-white">{r.title}</p><p className="mt-2 text-sky-300">{auctionTon(r.highest_nano??r.opening_nano)} GRAM</p><p className="mt-1 text-sm text-zinc-400"><AuctionCountdown row={r}/></p></Link>)}</div>}
 </section>
}
