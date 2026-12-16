// Listing observation only. No signing, settlement or Telegram polling.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
const endpoint="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-offchain-observer";
export async function runListingObserver(token,fetcher=fetch){
 if(typeof token!=="string"||token.length<48||token.length>256||/\s/.test(token))throw Error("Observer credential invalid");
 const r=await fetcher(endpoint,{method:"POST",redirect:"error",signal:AbortSignal.timeout(40000),headers:{"content-type":"application/json","x-v4-offchain-token":token},body:"{}"});
 if(!r.ok)throw Error("Observer rejected: "+r.status);
 const x=await r.json();
 if(x.success!==true||x.mayBroadcast!==false||![x.scanned,x.updated,x.removed].every(n=>Number.isInteger(n)&&n>=0&&n<=4)||x.updated>x.scanned||x.removed>x.updated)throw Error("Unexpected observer response");
 return {listing_observer:true,scanned:x.scanned,updated:x.updated,removed:x.removed,mayBroadcast:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const dir=process.env.CREDENTIALS_DIRECTORY;if(!dir)throw Error("Missing credential directory");
  const token=readFileSync(join(dir,"observer-token"),"utf8").trim();
  console.log(JSON.stringify(await runListingObserver(token)));
 }catch{console.error(JSON.stringify({listing_observer:true,success:false,mayBroadcast:false}));process.exitCode=1;}
}
