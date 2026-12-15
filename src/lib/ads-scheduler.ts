export const desktopSlots=["L1","R1","L2","R2","L3","R3","L4","R4","L5","R5","L6","R6"] as const;
type Candidate={id:string;campaign_id?:string;placement:string;kind:string;ends_at:string|null;sort_order:number;delivery_pin?:string|null;delivery_interval?:number|null;ctr?:number|null};
export function scheduleAds<T extends Candidate>(items:readonly T[],round:number,now:number,hidden:ReadonlySet<string>=new Set()):Record<string,T>{
 const result:Record<string,T>={};
 const live=items.filter(x=>!x.ends_at||Date.parse(x.ends_at)>now);
 for(const slots of [desktopSlots,["mobile"]]){
  const used=new Set<string>();
  const key=(x:T)=>x.campaign_id??x.id;
  const pool=live.filter(x=>slots.some(s=>s===x.placement)&&x.kind==="cpc");
  const ids=[...new Set(pool.map(key))].sort();
  const start=ids.length?round%ids.length:0;
  const order=[...ids.slice(start),...ids.slice(0,start)];
  for(const placement of slots){
   const fixed=live.filter(x=>x.placement===placement&&x.kind==="fixed");
   const official=live.filter(x=>x.placement===placement&&!["cpc","fixed","free"].includes(x.kind)).sort((a,b)=>a.sort_order-b.sort_order||a.id.localeCompare(b.id));
   const candidates=(hidden.has(placement)?official:fixed.length?fixed:official).filter(x=>!used.has(key(x)));
   if(candidates.length){const item=candidates[round%candidates.length];result[placement]=item;used.add(key(item));}
  }
  for(const placement of slots){
   if(result[placement]||hidden.has(placement))continue;
   const pinned=pool.find(x=>x.placement===placement&&x.delivery_pin===placement&&!used.has(key(x)));
   if(pinned){result[placement]=pinned;used.add(key(pinned));}
  }
  for(const placement of slots){
   if(result[placement]||hidden.has(placement))continue;
   const eligible=pool.filter(x=>x.placement===placement&&(!x.delivery_pin||!slots.some(s=>s===x.delivery_pin)||x.delivery_pin===placement));
   const id=order.find(id=>!used.has(id)&&eligible.some(x=>key(x)===id));
   const item=id===undefined?live.filter(x=>x.kind==="free"&&x.placement===placement&&!used.has(key(x))).sort((a,b)=>a.sort_order-b.sort_order||a.id.localeCompare(b.id))[0]:eligible.find(x=>key(x)===id);
   if(item){result[placement]=item;used.add(key(item));}
  }
 }
 return result;
}
// Only display timing is adaptive; neither local interactions nor dwell grant a billable receipt.
export function rotationDelay(round:number,clicks:number,items:readonly Candidate[]=[]):number{
 const configured=items.map(x=>x.delivery_interval??0).filter(x=>Number.isFinite(x)&&x>=20&&x<=120);
 if(round===0)return Math.max(20000,...configured.map(x=>x*1000));
 const rates=items.filter(x=>typeof x.ctr==="number"&&Number.isFinite(x.ctr)).map(x=>Math.max(0,Math.min(1,x.ctr!)));
 const ctr=rates.length?rates.reduce((a,b)=>a+b,0)/rates.length:0;
 return Math.max(...configured.map(x=>x*1000),Math.max(15000,Math.min(40000,20000+Math.min(round,6)*2000+Math.min(clicks,3)*2000+Math.round(ctr*8000))));
}
