// One-shot scoped refund acceptance. Never modify the disabled draft or start a service.
// Execution requires a separately supplied local sponsor profile and explicit operator action.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {join} from "node:path";
import {privateFile,executeAuctionOnce} from "./nft-auction-executor.mjs";
const check=(x,m)=>{if(!x)throw Error(m)};
const base="/etc/freegment-nft-auction/pilot-draft",state="/var/lib/freegment-nft-auction";
export function firstRefundScope(p){
 check(p?.networkGlobalId===-3&&p.fixtureOnly===true&&p.walletMode==="four-wallet-zero-fee"&&p.executionApproved===false&&p.approvalExpiresAt===0&&p.feeBps===0&&p.costsNano==="0"&&p.reserveNano==="200000000"&&p.openingNano==="500000000"&&p.maxPrincipalNano==="1000000000","Disabled private test fixture required");
 return {bidId:"1",recipient:p.buyerA,amountNano:"700000000"};
}
async function main(){
 check(process.getuid()===0&&process.cwd()==="/opt/freegment-nft-auction/contracts/marketplace","Isolated root operator required");
 const p=JSON.parse(privateFile(join(base,"policy.json"),1048576)),scope=firstRefundScope(p);
 const [mode,approval,...extra]=process.argv.slice(2);
 check(extra.length===0&&["prepare","execute"].includes(mode)&&(mode==="prepare"?approval===undefined:approval==="--approve-testnet-refund-1-"+p.auctionId),"Exact one-refund approval required");
 const key=[-3,p.auction,p.auctionId,"refund","1"].join("/"),file=createHash("sha256").update(JSON.stringify(key)).digest("hex")+".json";
 const candidate=JSON.parse(privateFile(join(state,"candidates",file),1048576));
 check(candidate.recordType==="candidate-only"&&candidate.key===key&&candidate.kind==="refund"&&candidate.bidId==="1"&&candidate.auction===p.auction&&candidate.maySign===false&&candidate.mayBroadcast===false,"Authenticated refund candidate missing");
 console.log(JSON.stringify({auctionId:p.auctionId,networkGlobalId:-3,scope,sponsor:p.sponsor,attachmentNano:"100000000",candidateRecorded:true,executionApproved:false,mayBroadcast:false}));
 if(mode==="prepare")return;
 // Ephemeral approval only for the requested refund and this invocation. The
 // common executor reauthenticates all current and historical proof bytes,
 // checks the local sponsor identity and persists admission before sending.
 const approved={...p,executionApproved:true,approvalExpiresAt:Math.floor(Date.now()/1000)+1800};
 console.log(JSON.stringify(await executeAuctionOnce(approved,join(state,"attempts"),{checkOnly:false,refundScope:scope})));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
