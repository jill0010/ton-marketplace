import {readFileSync} from "node:fs";
const token=readFileSync("/etc/ton-v4-premium-observer/operator.token","utf8").trim();
if(!/^[0-9a-f]{64}$/.test(token))throw Error("Invalid operator token");
const url="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-premium-stablecoin-observer";
const headers={"content-type":"application/json","x-v4-premium-observer-token":token};
async function probe(route,pair){
 try{
  const r=await fetch(url,{method:"POST",redirect:"error",headers:{...headers,"x-v4-premium-preflight":route,"x-v4-premium-probe-pair":pair},body:"{}",signal:AbortSignal.timeout(65000)});
  const b=await r.json();
  const ok=r.ok&&b.success===true&&b.route===route&&b.pair===pair&&b.readOnly===true&&b.receiptVerified===false&&b.mayBroadcast===false;
  console.log(JSON.stringify({route,pair,ok,http:r.status,stage:b.stage??null,diagnostics:b.diagnostics??[],reason:b.reason??null}));
  return ok;
 }catch{console.log(JSON.stringify({route,pair,ok:false,stage:"transport"}));return false}
}
const bsc=await probe("USDT_BSC","primary_alternative");
let base=null;
for(const pair of ["primary_blockpi","primary_alchemy_public"]){
 if(await probe("USDC_Base",pair)){base=pair;break}
}
console.log(JSON.stringify({BSC:bsc?"primary_alternative":null,Base:base,configurationChanged:false,receiptVerified:false,mayBroadcast:false}));
if(!bsc||!base)process.exitCode=1;
