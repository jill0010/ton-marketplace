import type {GiftProduct,GiftView} from "./gift-view.ts"
import {remainingSeconds,validEnd} from "./market-time.ts"
import {AUCTION_MAX_NANO,auctionTerms,auctionTon,nextAuctionBid} from "../../supabase/functions/_shared/nft-auction-terms.ts"

export type RecordLine={at:number;party:string}&(
  {amount:bigint;event?:never}|{amount:null;event?:"mint"|"transfer"}
)
export type USDQuote={micros:bigint;observedAt:number;validUntil:number}
export type AuctionTerms={opening:string;highest:string;minimumStep:string;stepBps:number;buyNow?:string|null}
type BidLine=RecordLine & {amount:bigint}
export type CollectibleState=
  | {kind:"sale";amount:bigint;end?:number;acceptOffers:boolean;fixed:boolean}
  | {kind:"auction";terms:AuctionTerms;end:number;bids:readonly BidLine[]}
  | {kind:"sold";trade:BidLine;bids?:readonly BidLine[]}
export type Action="buy"|"bid"|"offer"|"contact"|"share"|"watch"|"rules"|"address"
// Off-chain fields are provided by a matched detail response. A listing, quote
// or member count is never evidence of ownership or a completed transaction.
export type PeerDetail={
  kind:"channel"|"group"|"bot";memberCount?:number
  ownership:"verified"|"pending"|"stale"|"unknown"
  status:"sale"|"sold"|"unlisted"|"held";plainShare:boolean
}
// Never substitute seller-controlled titles or descriptions for a missing handle.
export function publicPeerHandle(kind:string,username?:string){
  if(kind!=="channel"&&kind!=="group"&&kind!=="bot")return null
  return username&&/^[A-Za-z0-9_]{1,32}$/.test(username)?"@"+username:"—"
}
export type CollectibleView={
  peer?:PeerDetail
  productId:string;version:number;now:number;state:CollectibleState
  product?:GiftProduct;gift?:GiftView;verified:boolean;history:readonly RecordLine[];usd?:USDQuote
  permissions:{trade:boolean;offer:boolean;contact:boolean;share:boolean;watch:boolean}
  watching:boolean;act:(action:Action,value?:string)=>void
}
export function bidValues(terms:AuctionTerms){
  const high=BigInt(terms.highest)
  const minimum=nextAuctionBid(terms.opening,terms.highest,terms.minimumStep,terms.stepBps)
  return {high,minimum,step:minimum-high,percent:terms.stepBps/100}
}
// Amounts supplied by the auction are nano strings. Keep the seller validation
// shared with draft creation, and never use a fixed-price quote for a buyout.
function buyNowAmount(terms:AuctionTerms){
  const value=terms.buyNow
  if(!value||!/^[1-9][0-9]{0,18}$/.test(value))return null
  try{
    const checked=auctionTerms(auctionTon(terms.opening),auctionTon(value))
    return checked.buy_now_nano===value&&BigInt(value)>BigInt(terms.highest)?BigInt(value):null
  }catch{return null}
}

export function acceptsAuctionBid(terms:AuctionTerms,amount:bigint){
  const cap=buyNowAmount(terms)
  return amount>0n&&amount<=AUCTION_MAX_NANO&&amount>=bidValues(terms).minimum&&(cap===null||amount<cap)
}

// USD is a separate indicative feed. Never derive it from a USDT anchor.
export function usdReference(nano:bigint,quote:USDQuote|undefined,now:number){
  if(!quote||quote.micros<=0n||nano<=0n||!Number.isSafeInteger(now)||
    !Number.isSafeInteger(quote.observedAt)||!Number.isSafeInteger(quote.validUntil)||
    !(quote.observedAt>0&&quote.observedAt<=now&&now<quote.validUntil))return null
  const cents=(nano*quote.micros+5000000000000n)/10000000000000n
  return "~$"+(cents/100n).toLocaleString("en-US")+"."+String(cents%100n).padStart(2,"0")
}

export function usernameActions(view:Pick<CollectibleView,"state"|"verified"|"now"|"permissions">){
  const {state:s,now,verified,permissions:p}=view
  const end=s.kind==="sold"?undefined:s.end
  const valid=Number.isSafeInteger(now)&&now>0&&(end===undefined?s.kind==="sale":
    validEnd(end)&&end>now)
  const open=verified&&valid&&(s.kind==="auction"||(s.kind==="sale"&&s.amount>0n))
  const auxiliary:("offer"|"contact"|"share")[]=[]
  if(open&&s.kind==="sale"&&s.acceptOffers&&p.offer)auxiliary.push("offer")
  if(p.contact&&(open||s.kind==="sold"))auxiliary.push("contact")
  if(p.share)auxiliary.push("share")
  const buyNow=open&&p.trade&&s.kind==="auction"&&s.terms?.buyNow?buyNowAmount(s.terms):null
  const minimum=s.kind==="auction"&&s.terms?bidValues(s.terms).minimum:null
  const bidBlocked=minimum!==null&&(minimum>AUCTION_MAX_NANO||(buyNow!==null&&minimum>=buyNow))
  return {...(buyNow!==null?{buyNow}:{}),primary:open&&p.trade&&!bidBlocked?(s.kind==="auction"?"bid":"buy"):null,
    auxiliary,watch:p.watch,remaining:valid?remainingSeconds(end,now):0,
    expired:s.kind!=="sold"&&!valid} as const
}

// Exact conversion for rendering only. Never use a display amount to authorize payment.
export function displayNano(value:string|null):bigint|null{
  if(!value||!/^\d{1,19}(?:\.\d{1,9})?$/.test(value))return null
  const [whole,fraction=""]=value.split(".")
  return BigInt(whole+fraction.padEnd(9,"0"))
}
