import {lstatSync,readFileSync} from "node:fs";
if(process.env.V4_OFFCHAIN_RATE_CACHE_TRIGGER_ENABLED!=="true"){console.log("V4 off-chain rate cache disabled");process.exit(0);}
const path="/etc/ton-v4-auto-rate/operator.token",st=lstatSync(path);
if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>512)throw Error("Unsafe rate operator token");
const token=readFileSync(path,"utf8").trim();
if(!/^[A-Za-z0-9._-]{48,256}$/.test(token))throw Error("Invalid rate operator token");
const response=await fetch("https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-auto-rate",{method:"POST",redirect:"error",signal:AbortSignal.timeout(25000),headers:{"content-type":"application/json","x-v4-auto-rate-token":token},body:"{}"});
if(!response.ok)throw Error("Rate cache HTTP "+response.status);
const data=await response.json();
if(data?.success!==true||data.state!=="cached"||data.transactionSubmitted!==false)throw Error("Invalid cache response");
console.log(JSON.stringify({state:"cached",observedAt:data.observedAt,transactionSubmitted:false}));
