import {readFileSync} from "node:fs";
const token=readFileSync("/etc/ton-v4-premium-observer/operator.token","utf8").trim();
if(!/^[0-9a-f]{64}$/.test(token))throw Error("Invalid operator token");
const url="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-premium-stablecoin-observer";
const headers={"content-type":"application/json","x-v4-premium-observer-token":token};
for(const route of ["USDT_BSC","USDC_Base"]){
 const passed=[];
 for(const pair of ["configured","primary_alternative","secondary_alternative"]){
  try{
   const r=await fetch(url,{method:"POST",redirect:"error",headers:{...headers,"x-v4-premium-preflight":route,"x-v4-premium-probe-pair":pair},body:"{}",signal:AbortSignal.timeout(65000)});
   const b=await r.json();
   const ok=r.ok&&b.success===true&&b.route===route&&b.pair===pair&&b.readOnly===true&&b.receiptVerified===false&&b.mayBroadcast===false;
   console.log(JSON.stringify({route,pair,ok,http:r.status,stage:b.stage??null,diagnostics:b.diagnostics??[],reason:b.reason??null}));
   if(ok){passed.push(pair);break}
  }catch{console.log(JSON.stringify({route,pair,ok:false,stage:"transport"}))}
 }
 console.log(JSON.stringify({route,recommendedPair:passed[0]??null,configurationChanged:false,receiptVerified:false,mayBroadcast:false}));
 if(!passed.length)process.exitCode=1;
}
