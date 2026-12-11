// Manual private Testnet custody only. RPC preflight is not finality.
// Does not enable auction bidding, the automatic executor or Mainnet.
import {Cell} from "@ton/core";
import {lstatSync,existsSync,openSync,writeFileSync,fsyncSync,closeSync} from "node:fs";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {privateFile} from "./nft-auction-executor.mjs";
import {deriveAuctionPilot} from "./nft-auction-pilot.mjs";
import {decodeAuctionStorage} from "./nft-auction-observer.mjs";
import {createAccountReader} from "./nft-auction-deployment.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const hash=c=>c.hash().toString("hex");
const base="/etc/freegment-nft-auction/pilot-draft",journal="/var/lib/freegment-nft-auction/attempts";
function cell(x){const c=Cell.fromBase64(x);check(!c.isExotic,"Unexpected exotic cell");return c}
export function verifyCustodySnapshot(p,c,a,n){
 check(p.networkGlobalId===-3&&p.fixtureOnly===true&&p.walletMode==="four-wallet-zero-fee"&&p.executionApproved===false&&p.approvalExpiresAt===0&&c.auction===p.auction&&c.nft===p.nft,"Disabled Testnet draft only");
 check(a.state==="active"&&n.state==="active"&&hash(cell(a.code))===p.codeHash&&hash(cell(n.code))===p.nftCodeHash,"Deployed code mismatch");
 const s=decodeAuctionStorage(cell(a.data)),d=cell(n.data).beginParse(),owner=d.loadAddress().toRawString();d.endParse();
 for(const k of ["auctionId","seller","manager","nft","treasury","networkGlobalId","openingNano","buyNowNano","minStepNano","reserveNano","feeBps","stepBps","duration","extension"])check(s[k]===p[k],"Immutable term mismatch: "+k);
 check(JSON.stringify(s.validators)===JSON.stringify(p.validators),"Validator mismatch");
 check(!s.quarantined&&s.paused&&s.leading==="0"&&s.lockedNano==="0"&&s.bids.length===0,"Unexpected auction state");
 if(s.state===0&&owner===p.seller){check(hash(cell(a.data))===hash(c.auctionInit.data),"Initial auction data mismatch");return {state:s.state,paused:s.paused,owner,codeMatched:true,auction:p.auction,nft:p.nft,readyForCustody:true,mayBroadcast:false}}
 check(s.state===1&&owner===p.auction,"Custody state requires reconciliation");
 return {state:s.state,paused:s.paused,owner,codeMatched:true,auction:p.auction,nft:p.nft,readyForCustody:false,custodyObserved:true,mayBroadcast:false};
}
async function main(){
 check(process.getuid()===0&&process.cwd()==="/opt/freegment-nft-auction/contracts/marketplace","Isolated root operator required");
 const p=JSON.parse(privateFile(join(base,"policy.json"),1048576));
 const c=deriveAuctionPilot(p,Cell.fromBoc(privateFile(join(base,"auction-code.boc"),1048576))[0],Cell.fromBoc(privateFile(join(base,"fixture-code.boc"),1048576))[0]);
 const args=process.argv.slice(2);
 check(args.length===1&&["inspect","--approve-testnet-custody-"+p.auctionId].includes(args[0]),"Exact custody approval required");
 const account=createAccountReader({includeCells:true}),a=await account(p.auction),n=await account(p.nft);
 const result=verifyCustodySnapshot(p,c,a,n);
 console.log(JSON.stringify(result,null,2));
 if(args[0]==="inspect")return;
 check(result.readyForCustody===true,"Custody already observed; no retry");
 const lock=join(journal,"custody-"+p.auctionId+".json"),st=lstatSync(journal);
 check(st.isDirectory()&&st.uid===0&&(st.mode&0o077)===0&&!existsSync(lock),"Prior custody attempt; reconcile only");
 const w=await account(p.seller);check(w.state==="active"&&BigInt(w.balanceNano)>150000000n,"Seller Testnet wallet not funded/active");
 const f=openSync(lock,"wx",0o600);
 try{writeFileSync(f,JSON.stringify({auctionId:p.auctionId,auction:p.auction,nft:p.nft,seller:p.seller,amountNano:"100000000",submittedOrUnknown:true,mayRetry:false}));fsyncSync(f)}finally{closeSync(f)}
 const dir=openSync(journal,"r");try{fsyncSync(dir)}finally{closeSync(dir)}
 const env={PATH:"/opt/ton-node24/bin:/usr/local/bin:/usr/bin:/bin",HOME:process.env.HOME??"/root",TERM:process.env.TERM??"xterm",LANG:"C.UTF-8",AUCTION_CUSTODY_NETWORK:"-3",AUCTION_CUSTODY_APPROVED:"true",AUCTION_CUSTODY_AUCTION:p.auction,AUCTION_CUSTODY_NFT:p.nft,AUCTION_CUSTODY_SELLER:p.seller,AUCTION_CUSTODY_MANAGER:p.manager,AUCTION_CUSTODY_ID:p.auctionId};
 if(process.env.TONCENTER_TESTNET_API_KEY)env.TONCENTER_API_KEY=process.env.TONCENTER_TESTNET_API_KEY;
 const r=spawnSync("/usr/local/bin/acton",["script","scripts/nft-auction-custody.tolk","--net","testnet","--tonconnect"],{env,stdio:"inherit",timeout:600000});
 check(!r.error&&r.status===0,"Custody attempt uncertain; reconcile only");
 console.log(JSON.stringify({submittedOrUnknown:true,mayRetry:false,mayBroadcast:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
