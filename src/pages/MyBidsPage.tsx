import {useEffect,useState} from "react"
import {Address} from "@ton/core"
import {Link} from "react-router-dom"
import {useTonWallet} from "@tonconnect/ui-react"
import {useVerifiedTonWallet} from "../hooks/useVerifiedTonWallet"
import {useLanguage} from "../lib/useLanguage"
import {auctionRequest,type AuctionBid,type AuctionDraft,type AuctionSubscription,auctionKinds,auctionKindLabel} from "../lib/nftAuction"
import {auctionTon} from "../../supabase/functions/_shared/nft-auction-terms.ts"
export function MyBidsPage(){
 const {t}=useLanguage(),wallet=useTonWallet(),{isWalletVerified,connectAndVerifyWallet,connecting,verifying}=useVerifiedTonWallet()
 const address=isWalletVerified&&wallet?.account.chain==="-239"?Address.parse(wallet.account.address).toRawString():null
 const [result,setResult]=useState<{wallet:string;bids:AuctionBid[];drafts:AuctionDraft[];subscriptions:AuctionSubscription[]}|null>(null),[error,setError]=useState(false),[busy,setBusy]=useState(false)
 useEffect(()=>{let live=true;setResult(null);setError(false);if(!address){setBusy(false);return}
  setBusy(true);const refresh=async()=>{try{const [b,d,s]=await Promise.all([auctionRequest({action:"my-bids",wallet:address}),auctionRequest({action:"my-drafts",wallet:address}),auctionRequest({action:"my-subscriptions",wallet:address})]);if(b.wallet!==address||d.wallet!==address||s.wallet!==address)throw Error("Wallet mismatch");if(live){setResult({wallet:address,bids:b.items,drafts:d.items,subscriptions:s.items});setError(false)}}catch{if(live){setError(true);setResult(null)}}finally{if(live)setBusy(false)}}
  void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>{live=false;clearInterval(timer)}
 },[address])
 const [kind,setKind]=useState("all"),[order,setOrder]=useState("newest")
 const own=result?.wallet===address?result:null
 const visible=(own?.bids??[]).filter(b=>kind==="all"||b.v4_nft_auctions.asset_type===kind).sort((a,b)=>order==="newest"?b.accepted_at-a.accepted_at:a.accepted_at-b.accepted_at)
 const status=(s:string)=>({leading:t("Leading","领先"),outbid:t("Outbid","已被超价"),refund_pending:t("Refund pending","等待退款"),refund_dispatched:t("Refund sent — verifying","退款已发送，等待核验"),refunded:t("Refund verified","退款已核验"),won:t("Won","竞拍成功"),settlement_pending:t("Settlement pending","等待结算"),settled:t("Settlement verified","结算已核验"),quarantined:t("Needs review","需要复核")}[s]??s)
 return <div className="mx-auto max-w-4xl space-y-5 text-white"><h1 className="text-3xl font-semibold">{t("My Bids","我的出价")}</h1><p className="text-sm text-zinc-400">{t("Only records linked to your verified TON wallet.","仅展示已验证 TON 钱包关联的记录。")}</p>
 {!address&&<button disabled={connecting||verifying} onClick={()=>void connectAndVerifyWallet(true)} className="rounded-xl bg-sky-600 px-4 py-3">{t("Connect and verify wallet","连接并验证钱包")}</button>}
 {address&&busy&&<p>{t("Loading…","加载中…")}</p>}{address&&error&&<p role="alert">{t("Auction service unavailable.","拍卖服务暂不可用。")}</p>}
 {own&&<><section className="space-y-3"><h2 className="text-lg font-semibold">{t("Bidding history","出价记录")}</h2><div className="flex flex-wrap gap-2"><select value={kind} onChange={e=>setKind(e.target.value)} className="rounded-lg bg-[#202734] p-2">{auctionKinds.map(k=><option key={k} value={k}>{auctionKindLabel(k,t)}</option>)}</select><select value={order} onChange={e=>setOrder(e.target.value)} className="rounded-lg bg-[#202734] p-2"><option value="newest">{t("Newest first","最新优先")}</option><option value="oldest">{t("Oldest first","最早优先")}</option></select></div>{visible.length===0&&<p className="text-zinc-400">{t("No bids yet.","暂无出价。")}</p>}{visible.map(b=><article key={b.auction_ref+":"+b.bid_id} className="rounded-xl border border-white/10 p-4"><Link to={"/auction/"+b.auction_ref} className="text-sky-300">{b.v4_nft_auctions.title}</Link><p>{auctionTon(b.principal_nano)} TON · {status(b.state)}</p><p className="text-xs text-zinc-400">{t("Reserve","预留金")}: {auctionTon(b.reserve_nano)} TON · {new Date(b.accepted_at*1000).toLocaleString()}</p>{b.receipt_hash&&<p className="break-all text-xs text-zinc-400">{t("Verified receipt","到账凭证")}: {b.receipt_hash}</p>}</article>)}</section><section className="space-y-3"><h2 className="text-lg font-semibold">{t("My auction drafts","我的拍卖草稿")}</h2>{!own.drafts.length&&<p className="text-zinc-400">{t("No drafts yet.","暂无草稿。")}</p>}{own.drafts.map(d=><article key={d.id} className="rounded-xl border border-white/10 p-4"><p>{d.title} · {t("Draft only","仅草稿")}</p><p>{auctionTon(d.opening_nano)} TON{d.buy_now_nano?" / "+auctionTon(d.buy_now_nano)+" TON":""}</p></article>)}</section><section className="space-y-3"><h2 className="text-lg font-semibold">{t("Auction watchlist","关注的拍卖")}</h2><p className="text-xs text-zinc-400">{t("Website updates only. Telegram alerts are not connected yet.","仅网站内更新，Telegram 提醒尚未接入。")}</p>{own.subscriptions.length===0&&<p className="text-zinc-400">{t("No watched auctions.","暂无关注拍卖。")}</p>}{own.subscriptions.map(s=><article key={s.auction_ref} className="rounded-xl border border-white/10 p-4"><Link to={"/auction/"+s.auction_ref} className="text-sky-300">{s.v4_nft_auctions.title}</Link><p>{auctionTon(s.v4_nft_auctions.highest_nano??s.v4_nft_auctions.opening_nano)} TON · {s.v4_nft_auctions.state}</p></article>)}</section></>}
 <Link to="/assets" className="text-sky-400">{t("Go to My Assets","前往我的资产")}</Link>
 </div>
}
