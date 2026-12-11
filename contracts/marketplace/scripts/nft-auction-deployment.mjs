// Local operator: inspect by default; separate explicit deployment approvals.
// This module does not approve or enable the automated auction executor.
import {Cell,Address} from "@ton/core";
import {createHash} from "node:crypto";
import {lstatSync,openSync,writeFileSync,fsyncSync,closeSync,existsSync} from "node:fs";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {privateFile} from "./nft-auction-executor.mjs";
import {deriveAuctionPilot} from "./nft-auction-pilot.mjs";
import {hashes} from "./nft-auction-enroll.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const folder="/etc/freegment-nft-auction/pilot-draft";
const state="/var/lib/freegment-nft-auction/attempts";
export function deploymentRecord(p,c,kind){
 check(p.networkGlobalId===-3&&p.fixtureOnly===true&&p.walletMode==="four-wallet-zero-fee"&&p.executionApproved===false&&p.approvalExpiresAt===0,"Disabled four-wallet draft required");
 check(p.codeHash===hashes.auction&&p.nftCodeHash===hashes.nft&&c.auction===p.auction&&c.nft===p.nft&&["nft","auction"].includes(kind),"Reviewed deployment mismatch");
 const init=kind==="nft"?c.nftInit:c.auctionInit;
 return {networkGlobalId:-3,auctionId:p.auctionId,step:kind,from:kind==="nft"?p.seller:p.manager,destination:kind==="nft"?p.nft:p.auction,amountNano:kind==="nft"?"100000000":"1000000000",codeHash:hash(init.code),dataHash:hash(init.data)};
}
function invoke(p,c,record,send){
 const init=record.step==="nft"?c.nftInit:c.auctionInit;
 const env={PATH:"/opt/ton-node24/bin:/usr/local/bin:/usr/bin:/bin",HOME:process.env.HOME??"/root",TERM:process.env.TERM??"xterm",LANG:"C.UTF-8",AUCTION_DEPLOY_NETWORK:"-3",AUCTION_DEPLOY_KIND:record.step==="nft"?"1":"2",AUCTION_DEPLOY_DATA:init.data.toBoc().toString("base64"),AUCTION_DEPLOY_ADDRESS:record.destination,AUCTION_DEPLOY_WALLET:record.from,AUCTION_DEPLOY_CODE_HASH:BigInt("0x"+record.codeHash).toString(),AUCTION_DEPLOY_DATA_HASH:BigInt("0x"+record.dataHash).toString(),AUCTION_DEPLOY_ID:p.auctionId,AUCTION_DEPLOY_APPROVED:String(send)};
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 const args=["script","scripts/nft-auction-deploy.tolk",...(send?["--net","testnet","--tonconnect"]:[])];
 const r=spawnSync("/usr/local/bin/acton",args,{env,stdio:send?"inherit":["ignore","pipe","pipe"],encoding:"utf8",timeout:send?600000:120000});
 if(!send&&r.status!==0)process.stderr.write(r.stderr??"");
 check(!r.error&&r.status===0&&(send||r.stdout.includes("AUCTION_DEPLOY_STATEINIT_MATCHED: true")),send?"Submission uncertain; do not repeat":"Offline Acton preflight failed");
}
async function account(address){
 const u=new URL("https://testnet.toncenter.com/api/v2/getAddressInformation");u.searchParams.set("address",address);
 const r=await fetch(u,{redirect:"error",signal:AbortSignal.timeout(15000),headers:process.env.TONCENTER_TESTNET_API_KEY?{"X-API-Key":process.env.TONCENTER_TESTNET_API_KEY}:{}});
 check(r.ok,"Testnet account read unavailable: HTTP "+r.status);
 const j=await r.json();check(j.ok===true&&/^\d+$/.test(String(j.result?.balance))&&typeof j.result?.state==="string","Bad account result");
 return {state:j.result.state,balanceNano:String(j.result.balance)};
}
function one(file){const cells=Cell.fromBoc(privateFile(file,1048576));check(cells.length===1&&!cells[0].isExotic,"Invalid code BOC");return cells[0]}
function saveLock(record){
 const s=lstatSync(state);check(s.isDirectory()&&s.uid===0&&(s.mode&0o077)===0,"Private attempt directory required");
 const path=join(state,"deploy-"+record.auctionId+"-"+record.step+".json"),f=openSync(path,"wx",0o600);
 try{writeFileSync(f,JSON.stringify({record,recordHash:digest(record),submittedOrUnknown:true,mayRetry:false}));fsyncSync(f)}finally{closeSync(f)}
 const d=openSync(state,"r");try{fsyncSync(d)}finally{closeSync(d)}
}
async function main(){
 check(process.getuid()===0&&process.cwd()==="/opt/freegment-nft-auction/contracts/marketplace","Isolated root operator required");
 const [mode,kind,approval,...extra]=process.argv.slice(2);check(extra.length===0&&["inspect","deploy"].includes(mode),"Inspect or deploy required");
 const p=JSON.parse(privateFile(join(folder,"policy.json"),1048576).toString("utf8"));
 const c=deriveAuctionPilot(p,one(join(folder,"auction-code.boc")),one(join(folder,"fixture-code.boc")));
 if(mode==="inspect"){
  check(kind===undefined&&approval===undefined,"Unexpected inspect arguments");
  const result={auctionId:p.auctionId,networkGlobalId:-3,contracts:{},wallets:{},executionApproved:false,mayBroadcast:false};
  for(const k of ["nft","auction"]){const rec=deploymentRecord(p,c,k);invoke(p,c,rec,false);result.contracts[k]={...rec,recordHash:digest(rec),...(await account(rec.destination))};await new Promise(r=>setTimeout(r,1200))}
  for(const k of ["seller","manager","buyerA","buyerB"]){result.wallets[k]={address:p[k],...(await account(p[k]))};await new Promise(r=>setTimeout(r,1200))}
  console.log(JSON.stringify(result,null,2));return;
 }
 const rec=deploymentRecord(p,c,kind);
 check(approval==="--approve-testnet-"+kind+"-"+digest(rec),"Exact deployment approval required");
 check(!existsSync(join(state,"deploy-"+rec.auctionId+"-"+kind+".json")),"Previous deployment attempt; reconcile only");
 invoke(p,c,rec,false);
 const target=await account(rec.destination);check(target.state==="uninitialized"||target.state==="nonexist","Destination already active or frozen");
 const wallet=await account(rec.from);check(wallet.state==="active"&&BigInt(wallet.balanceNano)>BigInt(rec.amountNano)+50000000n,"Insufficient Testnet balance");
 saveLock(rec);invoke(p,c,rec,true);
 console.log(JSON.stringify({step:kind,submittedOrUnknown:true,mayRetry:false,mayBroadcast:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
