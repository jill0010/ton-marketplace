// Fixture-only read-only raw proof transport. Raw JSON is never an authority;
// every process independently authenticates the same block/account bytes.
import {setTimeout as sleep} from "node:timers/promises";
export const MAX_RAW_SNAPSHOT_BYTES=64*1024*1024;
const ORIGIN="https://testnet.tonapi.io";
const MAX_RESPONSE=32*1024*1024;
const check=(x,m)=>{if(!x)throw Error(m)};
function validUrl(input){
 const u=new URL(input);
 check(u.origin===ORIGIN&&!u.username&&!u.password&&
  (/^\/v2\/liteserver\/(get_block|get_account_state)\//.test(u.pathname)||
   u.pathname==="/v2/liteserver/get_masterchain_info_ext"),"Unapproved raw Testnet endpoint");
 return u.href;
}
export function createFixtureRawReader({snapshot,fetcher=fetch,wait=sleep,clock=Date.now}={}){
 const offline=snapshot!==undefined;
 check(!offline||(snapshot&&typeof snapshot==="object"&&!Array.isArray(snapshot)&&Object.keys(snapshot).length<=6&&Buffer.byteLength(JSON.stringify(snapshot))<=MAX_RAW_SNAPSHOT_BYTES),"Invalid raw proof snapshot");
 const memo=Object.create(null);
 let previous=-Infinity,queue=Promise.resolve();
 async function read(key,options){
  if(Object.hasOwn(memo,key))return Response.json(memo[key]);
  if(offline){
   check(Object.hasOwn(snapshot,key),"Raw proof missing from snapshot");
   const value=snapshot[key];
   check(value&&typeof value==="object"&&!Array.isArray(value),"Invalid raw proof response");
   memo[key]=value;return Response.json(value);
  }
  for(let attempt=0;attempt<6;attempt++){
   const delay=3000-(clock()-previous);if(delay>0)await wait(delay);
   previous=clock();
   let response;
   try{response=await fetcher(key,{...options,signal:AbortSignal.timeout(22000),redirect:"error",method:"GET"})}
   catch(e){
    if(attempt===5||!(e?.message==="fetch failed"||["AbortError","TimeoutError"].includes(e?.name)))throw e;
    await wait(Math.min(60000,5000*2**attempt));continue;
   }
   if([429,500,502,503,504].includes(response.status)&&attempt<5){
    const header=response.headers.get("retry-after"),seconds=header&&/^\d+$/.test(header)?Number(header):0;
    const date=header&&!seconds?Date.parse(header):NaN;
    const ms=Math.max(seconds*1000,Number.isFinite(date)?date-clock():0);
    check(ms<=120000,"Raw Testnet retry window too long");
    const backoff=Math.max(ms,Math.min(60000,5000*2**attempt));
    process.stderr.write("Raw TESTNET HTTP "+response.status+"; backoff "+Math.ceil(backoff/1000)+"s\n");
    await response.body?.cancel();await wait(backoff);continue;
   }
   check(response.status===200,"Raw TESTNET HTTP "+response.status);
   const length=Number(response.headers.get("content-length")||0);
   check(length<=MAX_RESPONSE,"Raw response exceeds limit");
   const text=await response.text();
   check(Buffer.byteLength(text)<=MAX_RESPONSE,"Raw response exceeds limit");
   const value=JSON.parse(text);
   check(value&&typeof value==="object"&&!Array.isArray(value),"Malformed raw proof JSON");
   memo[key]=value;
   check(Object.keys(memo).length<=6&&Buffer.byteLength(JSON.stringify(memo))<=MAX_RAW_SNAPSHOT_BYTES,"Raw snapshot exceeds limit");
   return Response.json(value);
  }
  throw Error("Raw Testnet proof retries exhausted");
 }
 return {fetcher:(input,options={})=>{
  const key=validUrl(input);
  check(!options.method||options.method==="GET","Read-only raw proof transport");
  const task=queue.then(()=>read(key,options));queue=task.catch(()=>{});return task;
 },exportSnapshot:()=>JSON.parse(JSON.stringify(memo))};
}
