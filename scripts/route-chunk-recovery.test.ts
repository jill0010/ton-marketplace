import {isRouteChunkFailure,claimRouteChunkReload,loadRouteWithRecovery} from "../src/lib/route-chunk-recovery.ts";
function assert(value:boolean,message:string){if(!value)throw Error(message)}
const error=new TypeError("Failed to fetch dynamically imported module: https://freegment.com/assets/ProductPage-old.js");
function fixture(href="https://freegment.com/assets"){
 const values=new Map<string,string>([["ton-marketplace-pending-listing-v3:seller:asset","original"]]);
 const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v)},removeItem:(k:string)=>{values.delete(k)}};
 let current=href,reloads=0,online=true;
 const runtime={href:()=>current,storage:()=>storage,online:()=>online,reload:()=>{reloads++}};
 return {values,storage,runtime,go:(v:string)=>{current=v},offline:()=>{online=false},reloads:()=>reloads};
}
async function failed(f:ReturnType<typeof fixture>,load=async()=>{throw error}){
 try{await loadRouteWithRecovery(load,f.runtime);throw Error("expected failure")}catch(e){assert(e===error,"original error changed")}
}
Deno.test("one automatic reload for both asset and product routes, preserve pending listing",async()=>{
 for(const href of ["https://freegment.com/assets","https://freegment.com/product/123","https://freegment.com/premium","https://freegment.com/admin/tasks"]){
  const f=fixture(href);await failed(f);await failed(f);
  assert(f.reloads()===1,"reload must be bounded");
  assert(f.values.get("ton-marketplace-pending-listing-v3:seller:asset")==="original","pending listing changed");
  await loadRouteWithRecovery(async()=>true,f.runtime);
  await failed(f);assert(f.reloads()===2,"successful route should reset recovery");
 }
});
Deno.test("no reload for callback routes, sensitive URL, offline, late errors or business errors",async()=>{
 for(const href of ["https://freegment.com/telegram-login?code=abc","https://freegment.com/admin/reset-password","https://freegment.com/channels/recipient/123","https://freegment.com/product/123?access_token=abc","https://freegment.com/assets#secret"]){
  const f=fixture(href);await failed(f);assert(f.reloads()===0,"callback reloaded");
 }
 const f=fixture();f.offline();await failed(f);assert(f.reloads()===0,"offline reloaded");
 const g=fixture();await failed(g,async()=>{g.go("https://freegment.com/premium");throw error});assert(g.reloads()===0,"other route reloaded");
 assert(!isRouteChunkFailure(new Error("Failed to send a request to the Edge Function")),"business error misclassified");
 const bad={getItem:()=>{throw Error("blocked")},setItem:()=>{},removeItem:()=>{}};
 assert(!claimRouteChunkReload(error,"https://freegment.com/assets",bad),"unbounded reload");
});
