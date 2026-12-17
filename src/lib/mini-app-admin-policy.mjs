export const pages=["marketplace","assets","orders","auctions","store"];
export const features=["wallet","assets","subscriptions","support","language","publicShare","invite"];
export const modes=["disabled","root","verified","public"];
export const targets=["all",...pages.map(x=>"page:"+x),...features.map(x=>"feature:"+x)];
const record=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
const date=x=>typeof x==="string"&&Number.isFinite(Date.parse(x));
export const validReason=s=>typeof s==="string"&&[...s.trim()].length>=5&&[...s.trim()].length<=300&&!/[\p{Cc}<>]|https?:\/\//iu.test(s);
export function parseMiniAppAdminState(x){
 if(!record(x)||!modes.includes(x.mode)||typeof x.version!=="string"||!/^[0-9a-f]{32}$/.test(x.version)||!date(x.updatedAt)
 ||!Array.isArray(x.pages)||x.pages.length<1||x.pages.length>5||new Set(x.pages).size!==x.pages.length||!x.pages.every(p=>pages.includes(p))
 ||!record(x.features)||!features.every(k=>typeof x.features[k]==="boolean")
 ||!Array.isArray(x.recent)||x.recent.length>20||!x.recent.every(a=>record(a)&&typeof a.id==="string"&&/^[1-9][0-9]*$/.test(a.id)&&targets.includes(a.target)&&date(a.created_at)&&validReason(a.reason)))throw Error("MINI_APP_STATE_INVALID");
 return {mode:x.mode,version:x.version,updatedAt:x.updatedAt,pages:[...x.pages],
 features:Object.fromEntries(features.map(k=>[k,x.features[k]])),recent:x.recent.map(a=>({id:a.id,target:a.target,created_at:a.created_at,reason:a.reason}))};
}
export function canPause(s,target){
 if(!s||s.mode!=="root"||!targets.includes(target))return false;
 if(target==="all")return true;
 const [kind,key]=target.split(":");
 return kind==="page"?s.pages.length>1&&s.pages.includes(key):s.features[key]===true;
}
export function featureEffective(s,key){
 return s.mode==="root"&&s.features[key]===true&&(key!=="assets"||s.features.wallet===true);
}

export const metricEvents=["page_read","browse","search","detail","listing_check","account","wallet","linked_assets","subscriptions","support","language","share_eligible","share_unavailable","invite_eligible","invite_unavailable"];
const day=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x+"T00:00:00Z").toISOString().slice(0,10)===x;
export function parseMiniAppMetrics(x){
 if(!record(x)||typeof x.enabled!=="boolean"||!day(x.from)||!day(x.through)||Date.parse(x.through)-Date.parse(x.from)!==6*86400000||!record(x.counts)
 ||Object.keys(x.counts).some(k=>!metricEvents.includes(k)||typeof x.counts[k]!=="string"||!/^[1-9][0-9]{0,12}$/.test(x.counts[k])||BigInt(x.counts[k])>7000000000000n))throw Error("MINI_APP_METRICS_INVALID");
 return {enabled:x.enabled,from:x.from,through:x.through,counts:Object.fromEntries(metricEvents.map(k=>[k,x.counts[k]??"0"]))};
}
