import {readFileSync} from "node:fs";
const token=readFileSync("/etc/ton-v4-premium-observer/operator.token","utf8").trim();
if(!/^[0-9a-f]{64}$/.test(token))throw Error("Invalid operator token");
const url="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-premium-stablecoin-observer";
const routes=["USDT_ETH","USDC_ETH","USDT_POL","USDC_POL","USDT_BSC","USDC_Base","USDT_TRX","USDT_TON"];
const headers={"content-type":"application/json","x-v4-premium-observer-token":token};
const denied=await fetch(url,{method:"POST",redirect:"error",headers:{...headers,"x-v4-premium-observer-token":"invalid","x-v4-premium-preflight":"USDT_ETH"},body:"{}",signal:AbortSignal.timeout(15000)});
if(denied.status!==403)throw Error("Unauthorized probe not rejected");
let passed=0;
for(const route of routes){
 try{
  const r=await fetch(url,{method:"POST",redirect:"error",headers:{...headers,"x-v4-premium-preflight":route},body:"{}",signal:AbortSignal.timeout(65000)});
  const b=await r.json();
  const ok=r.ok&&b.success===true&&b.route===route&&b.readOnly===true&&b.mayBroadcast===false&&b.receiptVerified===false;
  if(ok)passed++;
  console.log(JSON.stringify({route,ok,http:r.status,stage:b.stage??null,decimals:ok?b.decimals??null:null,receiptVerified:false}));
 }catch{console.log(JSON.stringify({route,ok:false,stage:"transport"}))}
}
console.log(JSON.stringify({passed,total:routes.length,readOnly:true,paymentReleased:false,receiptVerified:false,mayBroadcast:false}));
if(passed!==routes.length)process.exitCode=1;
