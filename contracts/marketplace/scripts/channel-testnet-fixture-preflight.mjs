// Read-only indexer consistency check for the synthetic fixture. Not finality.
import {Address,Cell} from "@ton/core";
import {readFileSync} from "node:fs";
function check(ok,msg){if(!ok)throw Error(msg)}
function raw(s){return Address.parse(s).toRawString()}
const [phase,file]=process.argv.slice(2);
check(["describe","before","deployed","funded"].includes(phase)&&file,"Invalid fixture phase");
const log=readFileSync(file,"utf8");
function value(key){const rows=[...log.matchAll(new RegExp("^CHANNEL_FIXTURE_"+key+":\\s*(\\S+)","gm"))];check(rows.length===1,"Missing or ambiguous "+key);return rows[0][1]}
const vault=value("VAULT"),codeHash=BigInt(value("CODE_HASH")).toString(16).padStart(64,"0"),dataHash=BigInt(value("DATA_HASH")).toString(16).padStart(64,"0");
const nonce=value("ORDER"),deadline=Number(value("DEADLINE"));
check(nonce===process.env.CHANNEL_FIXTURE_NONCE&&deadline===Number(process.env.CHANNEL_FIXTURE_DEADLINE),"Fixture identity changed");
check(raw(vault)!==raw(process.env.CHANNEL_FIXTURE_BUYER)&&raw(vault)!==raw(process.env.CHANNEL_FIXTURE_SELLER),"Fixture parties collide");
if(phase==="describe"){
 console.log(JSON.stringify({vault:raw(vault),codeHash,dataHash,order:nonce,deadline,networkGlobalId:-3,priceNano:"10000000",reserveNano:"200000000",operatorDepositNano:"200000000",mayBroadcast:false}));
 process.exit(0);
}
check(process.env.CHANNEL_FIXTURE_NETWORK==="-3"&&process.env.CHANNEL_FIXTURE_APPROVED==="true"&&process.env.GITHUB_RUN_ATTEMPT==="1"&&process.env.GITHUB_REF==="refs/heads/feature/v4-unified","Not authorized Testnet workflow");
check(process.env.TONCENTER_API_KEY,"Missing Testnet API key");
async function info(address){
 const url=new URL("https://testnet.toncenter.com/api/v2/getAddressInformation");url.searchParams.set("address",address);
 const res=await fetch(url,{headers:{"X-API-Key":process.env.TONCENTER_API_KEY},redirect:"error",signal:AbortSignal.timeout(15000)});
 check(res.ok,"Testnet account query unavailable");
 const j=await res.json();check(j.ok===true&&j.result&&/^\d+$/.test(String(j.result.balance)),"Invalid account result");return j.result;
}
function bocHash(s){check(typeof s==="string"&&s.length>0&&s.length<2*1024*1024,"Missing account BOC");const cells=Cell.fromBoc(Buffer.from(s,"base64"));check(cells.length===1,"Unexpected BOC roots");return cells[0].hash().toString("hex")}
if(phase==="before"){
 check(Math.floor(Date.now()/1000)+60<deadline,"Too little payment time remains");
 const a=await info(vault);check(a.state==="uninitialized"&&BigInt(a.balance)===0n&&!a.code&&!a.data,"Vault already exists; never resend");
 const b=await info(process.env.CHANNEL_FIXTURE_BUYER);check(b.state==="active"&&BigInt(b.balance)>=510000000n,"Buyer needs at least 0.51 Testnet TON");
}else{
 const a=await info(vault);check(a.state==="active"&&bocHash(a.code)===codeHash,"Compiled code mismatch");
 if(phase==="deployed")check(bocHash(a.data)===dataHash&&BigInt(a.balance)>=150000000n&&Math.floor(Date.now()/1000)+30<deadline,"Deployment storage, balance or payment window mismatch");
 else check(BigInt(a.balance)>=210000000n&&bocHash(a.data)!==dataHash,"Funded state not observed");
}
console.log(JSON.stringify({phase,vault:raw(vault),codeHash,order:nonce,networkGlobalId:-3,indexerObservationOnly:true,mayMarkPaid:false,mayBroadcast:false}));
