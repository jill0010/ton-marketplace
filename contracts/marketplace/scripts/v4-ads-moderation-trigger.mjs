import {readFileSync} from "node:fs";
const endpoint=process.env.V4_ADS_MODERATION_ENDPOINT,file=process.env.V4_ADS_MODERATION_TOKEN_FILE;
if(!endpoint||!file)throw Error("Moderation config missing");
const u=new URL(endpoint);
if(u.protocol!=="https:"||u.hostname!=="qmvvlkierfiogituccbo.supabase.co"||u.pathname!=="/functions/v1/v4-ads-moderation-worker"||u.username||u.password||u.port||u.search||u.hash)throw Error("Unexpected moderation endpoint");
const token=readFileSync(file,"utf8").trim();if(token.length<48||token.length>256)throw Error("Invalid token");
const r=await fetch(u,{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-v4-ads-moderation-token":token},body:"{}",signal:AbortSignal.timeout(105000)});
const j=await r.json();if(!r.ok||j.success!==true||j.mayBroadcast!==false)throw Error("Moderation did not complete");
console.log(JSON.stringify({local:Number(j.local??0),external:Number(j.external??0),providersReady:j.providersReady===true,urlOnly:j.urlOnly===true,mayBroadcast:false}));
