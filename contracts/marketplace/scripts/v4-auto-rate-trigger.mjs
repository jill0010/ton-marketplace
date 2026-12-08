import {lstatSync,readFileSync} from "node:fs";
const path="/etc/ton-v4-auto-rate/operator.token";
if(process.env.V4_AUTO_RATE_TRIGGER_ENABLED!=="true"){console.log("V4 auto rate trigger disabled");process.exit(0);}
const st=lstatSync(path);
if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>512)throw Error("Unsafe rate operator token");
const token=readFileSync(path,"utf8").trim();
if(!/^[A-Za-z0-9._-]{48,256}$/.test(token))throw Error("Invalid rate operator token");
const response=await fetch("https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v4-auto-rate",{method:"POST",redirect:"error",signal:AbortSignal.timeout(120000),headers:{"content-type":"application/json","x-v4-auto-rate-token":token},body:"{}"});
if(!response.ok)throw Error("V4 rate publisher HTTP "+response.status);
const data=await response.json();
if(data?.success!==true||!["not_due","submitted_unconfirmed"].includes(data.state))throw Error("Invalid rate publisher response");
console.log(JSON.stringify({state:data.state,transactionSubmitted:data.transactionSubmitted===true,masterchainFinalized:false}));
