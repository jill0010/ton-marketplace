import {remainingSeconds,validEnd} from "./market-time.ts"
import {nextAuctionBid} from "../../supabase/functions/_shared/nft-auction-terms.ts"

export type RecordLine={at:number;party:string;amount:bigint|null}
export type USDQuote={micros:bigint;observedAt:number;validUntil:number}
export type AuctionTerms={opening:string;highest:string;minimumStep:string;stepBps:number}
export type UsernameState=
  | {kind:"sale";amount:bigint;end?:number;acceptOffers:boolean;fixed:boolean}
  | {kind:"auction";terms:AuctionTerms;end:number;bids:readonly (RecordLine & {amount:bigint})[]}
  | {kind:"sold";trade:RecordLine & {amount:bigint}}
export type Action="buy"|"bid"|"offer"|"contact"|"share"|"watch"|"rules"|"address"
export type UsernameView={
  productId:string;version:number;now:number;state:UsernameState
  verified:boolean;history:readonly RecordLine[];usd?:USDQuote
  permissions:{trade:boolean;offer:boolean;contact:boolean;share:boolean;watch:boolean}
  watching:boolean;act:(action:Action,value?:string)=>void
}
export function bidValues(terms:AuctionTerms){
  const high=BigInt(terms.highest)
  const minimum=nextAuctionBid(terms.opening,terms.highest,terms.minimumStep,terms.stepBps)
  return {high,minimum,step:minimum-high,percent:terms.stepBps/100}
}
// USD is a separate indicative feed. Never derive it from a USDT anchor.
export function usdReference(nano:bigint,quote:USDQuote|undefined,now:number){
  if(!quote||quote.micros<=0n||nano<=0n||!Number.isSafeInteger(now)||
    !Number.isSafeInteger(quote.observedAt)||!Number.isSafeInteger(quote.validUntil)||
    !(quote.observedAt>0&&quote.observedAt<=now&&now<quote.validUntil))return null
  const cents=(nano*quote.micros+5000000000000n)/10000000000000n
  return "~$"+(cents/100n).toLocaleString("en-US")+"."+String(cents%100n).padStart(2,"0")
}

export function usernameActions(view:Pick<UsernameView,"state"|"verified"|"now"|"permissions">){
  const {state:s,now,verified,permissions:p}=view
  const end=s.kind==="sold"?undefined:s.end
  const valid=Number.isSafeInteger(now)&&now>0&&(end===undefined?s.kind==="sale":
    validEnd(end)&&end>now)
  const open=verified&&valid&&(s.kind==="auction"||(s.kind==="sale"&&s.amount>0n))
  const auxiliary:("offer"|"contact"|"share")[]=[]
  if(open&&s.kind==="sale"&&s.acceptOffers&&p.offer)auxiliary.push("offer")
  if(p.contact&&(open||s.kind==="sold"))auxiliary.push("contact")
  if(p.share)auxiliary.push("share")
  return {primary:open&&p.trade?(s.kind==="auction"?"bid":"buy"):null,
    auxiliary,watch:p.watch,remaining:valid?remainingSeconds(end,now):0,
    expired:s.kind!=="sold"&&!valid} as const
}
