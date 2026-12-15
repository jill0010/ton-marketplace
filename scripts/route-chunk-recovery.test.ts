import {isRouteChunkFailure,claimAssetsChunkReload} from "../src/lib/route-chunk-recovery.ts";
function assert(value:boolean,message:string){if(!value)throw Error(message)}
Deno.test("assets lazy chunk failure gets one reload without touching pending listing data",()=>{
 const values=new Map<string,string>([["ton-marketplace-pending-listing-v3:seller:asset","original"]]);
 const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v)},removeItem:(k:string)=>{values.delete(k)}};
 const e=new TypeError("Failed to fetch dynamically imported module: https://freegment.com/assets/AssetsPage-old.js");
 assert(isRouteChunkFailure(e),"module error not recognized");
 assert(!claimAssetsChunkReload(e,"/premium",storage),"wrong route reloaded");
 assert(claimAssetsChunkReload(e,"/assets",storage),"first recovery blocked");
 assert(!claimAssetsChunkReload(e,"/assets",storage),"reload loop allowed");
 assert(values.get("ton-marketplace-pending-listing-v3:seller:asset")==="original","pending listing changed");
 assert(!claimAssetsChunkReload(new Error("Wallet confirmation rejected"),"/assets",storage),"business error reloaded");
});
Deno.test("unavailable storage and unrelated errors never trigger automatic reload",()=>{
 const bad={getItem:()=>{throw Error("blocked")},setItem:()=>{},removeItem:()=>{}};
 assert(!claimAssetsChunkReload(new Error("Failed to fetch dynamically imported module"),"/assets",bad),"unbounded reload");
 assert(!isRouteChunkFailure(new Error("Failed to send a request to the Edge Function")),"transaction error misclassified");
});
