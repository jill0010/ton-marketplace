// Read-only historical locator transport for this fixed Testnet fixture.
// Cached indexer JSON is untrusted: every transaction, block and current
// Account proof must still pass native verification in each signer.
import {setTimeout as sleep} from "node:timers/promises";
const ORIGIN="https://testnet.toncenter.com";
const PATHS=new Set(["/api/v3/transactions","/api/v3/transactionsByMessage","/api/v2/lookupBlock"]);
const TRANSIENT=new Set([429,500,502,503,504]);
const check=(x,m)=>{if(!x)throw Error(m)};
export function createFixtureLocatorReader({snapshot,fetcher=fetch,wait=sleep,clock=Date.now,apiKey=process.env.TONCENTER_TESTNET_API_KEY}={}){
 const offline=snapshot!==undefined;
 check(!offline||(snapshot&&typeof snapshot==="object"&&!Array.isArray(snapshot)&&Object.keys(snapshot).length<=12&&JSON.stringify(snapshot).length<=512*1024),"Invalid historical locator snapshot");
 const memo=Object.create(null);
 let previous=-Infinity;
 async function get(path,params){
  check(PATHS.has(path),"Unsupported Testnet locator endpoint");
  const url=new URL(path,ORIGIN);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,String(v));
  const key=url.href;
  if(Object.hasOwn(memo,key))return memo[key];
  if(offline){
   check(Object.hasOwn(snapshot,key),"Historical locator absent from snapshot");
   const value=snapshot[key];
   check(value&&typeof value==="object"&&!Array.isArray(value),"Malformed cached locator");
   memo[key]=value;return value;
  }
  for(let attempt=0;attempt<6;attempt++){
   const pause=3000-(clock()-previous);if(pause>0)await wait(pause);
   previous=clock();
   let response;
   try{
    response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(20000),headers:{accept:"application/json",...(apiKey?{"X-API-Key":apiKey}:{})}});
   }catch(error){
    if(attempt===5||!(error?.message==="fetch failed"||["AbortError","TimeoutError"].includes(error?.name)))throw error;
    await wait(Math.min(60000,5000*2**attempt));continue;
   }
   if(TRANSIENT.has(response.status)&&attempt<5){
    const header=response.headers?.get("retry-after"),seconds=header&&/^\d+$/.test(header)?Number(header):0;
    const date=header&&!seconds?Date.parse(header):NaN;
    const retryMs=Math.max(seconds*1000,Number.isFinite(date)?date-clock():0);
    check(retryMs<=120000,"Testnet indexer retry window too long; stop safely");
    const backoff=Math.max(retryMs,Math.min(60000,5000*2**attempt));
    process.stderr.write("TESTNET locator HTTP "+response.status+"; read-only backoff "+Math.ceil(backoff/1000)+"s\n");
    await response.body?.cancel();
    await wait(backoff);continue;
   }
   check(response.ok,"Testnet indexer unavailable: "+response.status);
   const value=await response.json();
   check(value&&typeof value==="object"&&!Array.isArray(value),"Malformed historical locator");
   memo[key]=value;
   check(Object.keys(memo).length<=12&&JSON.stringify(memo).length<=512*1024,"Historical locator snapshot too large");
   return value;
  }
  throw Error("Testnet locator retry exhausted");
 }
 return {get,exportSnapshot:()=>JSON.parse(JSON.stringify(memo))};
}
