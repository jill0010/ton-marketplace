import type {Page} from "./copy"
export type WalletContext={endpoint:string;apiKey:string;initData:string;expiresAt:number;page:Page}
export type ProofInput={network:string;address:string;state_init:string;public_key:string|null;proof:{timestamp:number;domain:{lengthBytes:number;value:string};payload:string;signature:string}}
type Action="status"|"issue"|"verify"|"unlink"|"ads_grant"|"ads_revoke"|"ads_read"
export type AdsData={paidNano:string;giftNano:string;couponNano:string;impressions:string;clicks:string;spendNano:string;campaigns:{title:string;status:string}[];more:boolean}
export type WalletStatus={walletActions:true;action:Action;verified:boolean;adsAuthorized:boolean;expiresAt:number;wallet?:string;proofExpiresAt?:number;payload?:string;ads?:AdsData}
const numeric=(v:unknown)=>typeof v==="string"&&/^\d{1,40}$/.test(v)
export async function walletRequest(ctx:WalletContext,action:Action,proof?:ProofInput):Promise<WalletStatus>{
 if(!ctx.initData||!ctx.apiKey||Date.now()>=ctx.expiresAt*1000)throw Error("Expired")
 const r=await fetch(ctx.endpoint,{method:"POST",headers:{"content-type":"application/json",apikey:ctx.apiKey},body:JSON.stringify({initData:ctx.initData,page:ctx.page,offset:0,wallet:{action,...(proof??{})}}),signal:AbortSignal.timeout(12000),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"})
 const p=await r.json()
 if(!r.ok||p.walletActions!==true||p.action!==action||typeof p.verified!=="boolean"||typeof p.adsAuthorized!=="boolean"||p.adsAuthorized&&!p.verified||
 !Number.isSafeInteger(p.expiresAt)||p.expiresAt*1000<=Date.now()||p.expiresAt>ctx.expiresAt||
 p.verified&&(!/^0:[0-9a-f]{64}$/.test(p.wallet??"")||!Number.isSafeInteger(p.proofExpiresAt)||p.proofExpiresAt*1000<=Date.now()||p.proofExpiresAt>p.expiresAt)||
 action==="issue"&&!/^mini-app-v1:[0-9a-f]{64}$/.test(p.payload??""))throw Error("Unavailable")
 if(p.ads&&(!p.adsAuthorized||action!=="ads_read"||![p.ads.paidNano,p.ads.giftNano,p.ads.couponNano,p.ads.impressions,p.ads.clicks,p.ads.spendNano].every(numeric)||
 !Array.isArray(p.ads.campaigns)||p.ads.campaigns.length>20||typeof p.ads.more!=="boolean"||!p.ads.campaigns.every((c:unknown)=>!!c&&typeof c==="object"&&"title" in c&&typeof c.title==="string"&&"status" in c&&typeof c.status==="string")))throw Error("Unavailable")
 return p
}
export function walletIsVerified(s:WalletStatus|null){return s?.verified===true&&!!s.proofExpiresAt&&s.proofExpiresAt*1000>Date.now()&&s.expiresAt*1000>Date.now()}
export const shortWallet=(address:string)=>address.slice(0,10)+"…"+address.slice(-8)
