// Local browser safety latch, not an authorization system or business record.
// Scope: only W04 on the fixed formal origin. No credentials or descriptions
// are persisted. Every write remains subject to server Auth, CAS and proof.
export type WriteIntent={action:string;items:{assetKey:string;expectedVersion:number}[]};
type Marker=WriteIntent&{scope:string};
export class W04DefiniteRefusal extends Error{}
const storageKey="freegment:w04:unconfirmed-write:v1";
const lockName="freegment:w04:single-write:v1";
const asset=/^(ton:nft:(0|-1):[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$/;
const actions=new Set(["upload_products","save_drafts","publish_listing","reprice","delist","renew","relist"]);
function valid(x:unknown):x is Marker{
 const v=x as Marker|null;
 return !!v&&typeof v.scope==="string"&&/^[0-9a-f]{64}$/.test(v.scope)&&actions.has(v.action)&&
  Array.isArray(v.items)&&v.items.length>0&&v.items.length<=50&&new Set(v.items.map(i=>i?.assetKey)).size===v.items.length&&
  v.items.every(i=>i&&asset.test(i.assetKey)&&Number.isSafeInteger(i.expectedVersion)&&i.expectedVersion>=0);
}
type StorageLike=Pick<Storage,"getItem"|"setItem"|"removeItem">;
type Exclusive=<T>(work:()=>Promise<T>)=>Promise<T>;
export function createW04WriteHold(d:{storage:()=>StorageLike;exclusive:Exclusive;scope:string;changed:()=>void;live:()=>boolean}){
 function inspect():{blocked:boolean;marker:Marker|null}{
  try{const raw=d.storage().getItem(storageKey);if(raw===null)return {blocked:false,marker:null};
   const marker:unknown=JSON.parse(raw);return {blocked:true,marker:valid(marker)&&marker.scope===d.scope?marker:null};
  }catch{return {blocked:true,marker:null}}
 }
 async function run<T>(intent:WriteIntent,work:()=>Promise<T>):Promise<T>{
  return d.exclusive(async()=>{
   if(!d.live()||inspect().blocked)throw Error("COMMIT_UNKNOWN_HOLD");
   const marker:Marker={scope:d.scope,action:intent.action,items:intent.items.map(i=>({assetKey:i.assetKey,expectedVersion:i.expectedVersion}))};
   if(!valid(marker))throw Error("COMMIT_UNKNOWN_HOLD");
   const raw=JSON.stringify(marker),storage=d.storage();
   // Persist BEFORE dispatch. A reload, route change or receipt expiry
   // cannot silently erase a possible write. No retry or age-based expiry.
   storage.setItem(storageKey,raw);
   if(storage.getItem(storageKey)!==raw)throw Error("COMMIT_UNKNOWN_HOLD");
   d.changed();
   function clear(){
    if(storage.getItem(storageKey)!==raw)throw Error("COMMIT_UNKNOWN_HOLD");
    storage.removeItem(storageKey);
    if(storage.getItem(storageKey)!==null)throw Error("COMMIT_UNKNOWN_HOLD");
    d.changed();
   }
   let value:T;
   try{value=await work()}catch(e){
    // Only an exact server refusal, after native continuity is checked,
    // may clear. Local timeouts, auth invalidation and unknown ACK never do.
    if(e instanceof W04DefiniteRefusal&&d.live())clear();
    throw e;
   }
   if(!d.live())throw Error("COMMIT_UNKNOWN_HOLD");
   clear();return value;
  });
 }
 return {inspect,run};
}
export type W04WriteHold=ReturnType<typeof createW04WriteHold>;
export async function browserW04WriteHold(scopeKey:string,live:()=>boolean,changed:()=>void){
 // Lock is shared across tabs. If unavailable, writes HOLD; reads stay usable.
 const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(scopeKey)));
 const scope=Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("");
 return createW04WriteHold({scope,storage:()=>window.localStorage,live,changed,
  exclusive:async work=>{
   if(!navigator.locks)throw Error("COMMIT_UNKNOWN_HOLD");
   return navigator.locks.request(lockName,work);
  }});
}
