// A complete, server-ordered view. Never infer recommendation order from a
// page of recent listings, local scores, seller identity or the price.
export type MarketCategory = "number" | "username" | "gift" | "offchain"
export const statuses = ["hot","auction","sold","sale"] as const
export const sorts = ["high","low","recent","ending"] as const
export type MarketFilters = Readonly<{
  status:typeof statuses[number]
  sort:"recommended"|typeof sorts[number]
  digits:"include"|"exclude"
}>
export const initialFilters:MarketFilters={status:"hot",sort:"recommended",digits:"include"}

// "recommended" is the absence of a manual sort. It is never a menu option.
export function selectStatus(value:MarketFilters,status:MarketFilters["status"]):MarketFilters{
  return {...value,status,sort:status==="hot"?"recommended":value.sort}
}

export function matchesAssetTab(type:string|undefined,tab:string){
  return tab==="all" || (tab==="peers" ? type==="channel"||type==="supergroup" : tab==="bot"&&type==="bot")
}

export type MarketFact = Readonly<{
  key:string
  category:MarketCategory
  number?:string
  status:"sale"|"auction"|"sold"|"display"
  // GRAM nano units from the same snapshot: sale / minimum bid / settlement.
  price:bigint|null
  listedAt:number
  endsAt?:number
}>
export type MarketSnapshot = Readonly<{
  // Unix seconds. No clock offsets or invented deadlines.
  now:number
  ordered:readonly MarketFact[]
}>

// Public listing time only. Never use payment, rate or authorization expiry.
export function listingEnd(fact:MarketFact,now:number){
  const end=fact.endsAt
  if(fact.status!=="sale" && (fact.status!=="auction" || fact.category==="offchain"))return
  if(Number.isSafeInteger(now)&&now>0&&end!==undefined&&Number.isSafeInteger(end)&&end>now&&end<=253402300799)return end
}

// Input rows already satisfy the existing search, series and peer filters.
// Narrow the supplied order without inserting recommendations outside the result.
export function filterMarket<T>(rows:readonly T[],key:(row:T)=>string,market:MarketSnapshot,
  category:MarketCategory,filters:MarketFilters):T[]{
  const {now,ordered}=market
  if(!Number.isSafeInteger(now)||now<=0)return []
  const lookup=new Map(rows.map(row=>[key(row),row]))
  const seen=new Set<string>()
  const selected:MarketFact[]=[]
  for(const fact of ordered){
    if(fact.category!==category || !lookup.has(fact.key))continue
    if(seen.has(fact.key))return []
    seen.add(fact.key)
    if(category==="number" && filters.digits==="exclude" && (!fact.number || fact.number.includes("4")))continue
    if(filters.status==="hot" ? fact.status==="sold" : filters.status!==fact.status)continue
    const timed=listingEnd(fact,now)!==undefined
    if(fact.status==="auction" && (!timed || category==="offchain"))continue
    if(fact.status==="sale" && fact.endsAt!==undefined && !timed)continue
    if(filters.sort==="ending" && (!timed || fact.status==="sold" || fact.status==="display"))continue
    selected.push(fact)
  }
  if(filters.sort!=="recommended")selected.sort((a,b)=>{
    const tie=a.listedAt-b.listedAt || (a.key<b.key?-1:a.key>b.key?1:0)
    if(filters.sort==="recent")return b.listedAt-a.listedAt || tie
    if(filters.sort==="ending")return a.endsAt!-b.endsAt! || tie
    if(a.price===b.price)return tie
    if(a.price===null)return 1
    if(b.price===null)return -1
    return (a.price<b.price?-1:1)*(filters.sort==="high"?-1:1)
  })
  return selected.map(f=>lookup.get(f.key)!)
}
