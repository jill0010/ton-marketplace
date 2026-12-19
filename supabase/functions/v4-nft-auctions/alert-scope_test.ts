import {scopedAuctionAlert} from "./alert-scope.ts";
const now=()=>Date.parse("2026-12-19T00:00:00Z"),a="10000000-0000-0000-0000-000000000001",s="10000000-0000-0000-0000-000000000002",wallet="0:"+"a".repeat(64),i={telegram_id:"42",verified_at:"2026-12-18T23:59:59.123456Z",expires_at:"2026-12-19T00:10:00Z"},body={action:"alert-preference",enabled:true,wallet,expected_telegram_id:i.telegram_id,expected_verified_at:i.verified_at,p_actor:"forged",p_session:"forged"};
const check=(ok:unknown)=>{if(!ok)throw Error("alert assertion failed")};
Deno.test("R6 D exact preference uses server actor/session and original revision",async()=>{
 const calls:{name:string;params:Record<string,unknown>}[]=[];
 const r=await scopedAuctionAlert(body,a,s,wallet,async(name,params)=>{calls.push({name,params});return name==="r5_profile_lookup"?i:name==="v4_auction_alert_preference"?true:{telegram_verified:true,enabled:true,can_disable:true,delivery_enabled:false,private:"hidden"}},now);
 check(r.status===200&&JSON.stringify(calls.map(c=>c.name))===JSON.stringify(["r5_profile_lookup","v4_auction_alert_preference","v4_auction_alert_status"]));
 check(calls[1].params.p_actor===a&&calls[1].params.p_session===s&&calls[1].params.p_verified_at===i.verified_at&&calls[1].params.p_id==="42"&&!Object.hasOwn(r.body,"private"));
});
Deno.test("R6 D stale/foreign/missing/rounded observation cannot reach preference or status",async()=>{
 for(const b of [{...body,expected_verified_at:"2026-12-18T23:59:59.123457Z"},{...body,expected_verified_at:new Date(i.verified_at).toISOString()},{...body,expected_telegram_id:"43"},{...body,expected_verified_at:undefined}]){
  const calls:string[]=[];const r=await scopedAuctionAlert(b,a,s,wallet,async(name)=>{calls.push(name);return i},now);
  check(r.status===409&&calls.length===1&&calls[0]==="r5_profile_lookup");
 }
});
Deno.test("R6 D preference/status authority loss or delivery-enabled projection rejected",async()=>{
 for(const projection of [null,{telegram_verified:true,enabled:true,can_disable:true,delivery_enabled:true},{telegram_verified:true,enabled:false,can_disable:false,delivery_enabled:false}]){
  const r=await scopedAuctionAlert(body,a,s,wallet,async(name)=>name==="r5_profile_lookup"?i:name==="v4_auction_alert_preference"?true:projection,now);check(r.status===409);
 }
 const r=await scopedAuctionAlert({...body,action:"alert-status"},a,s,wallet,async(name)=>name==="r5_profile_lookup"?i:{telegram_verified:true,enabled:false,can_disable:false,delivery_enabled:false},now);check(r.status===200);
});
