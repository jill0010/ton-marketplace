// Offline enrollment for the exact staged builds. No wallet mnemonic, RPC,
// deployment, service installation, or execution approval.
import {Cell,Address,beginCell} from "@ton/core";
import {randomBytes} from "node:crypto";
import {readFileSync,lstatSync,mkdirSync,writeFileSync,openSync,fsyncSync,closeSync} from "node:fs";
import {join} from "node:path";
import {createInterface} from "node:readline/promises";
import {pathToFileURL} from "node:url";
import {draftAuctionPolicy} from "./nft-auction-pilot-draft.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
export const hashes={auction:"f52188f811cacfbf33ccd0b43e97afa73338145a0af7bde52da34c7d2e0a31e9",nft:"8eaa85ce654684dc41f08da2616288517bd3bb016582c7428a292448c06e0c65"};
export function extractReviewedCode(json,expected){
 const pending=[json],matches=[];
 while(pending.length){
  const v=pending.pop();
  if(v&&typeof v==="object"){pending.push(...Object.values(v));continue}
  if(typeof v!=="string"||v.length<16||v.length>2*1024*1024)continue;
  try{
   const h=v.startsWith("0x")?v.slice(2):v;
   const bytes=/^[0-9a-f]+$/i.test(h)&&h.length%2===0?Buffer.from(h,"hex"):Buffer.from(v,"base64");
   const cells=Cell.fromBoc(bytes);
   if(cells.length===1&&!cells[0].isExotic&&cells[0].hash().toString("hex")===expected)matches.push(cells[0]);
  }catch{/* unrelated artifact field */}
 }
 check(matches.length>0,"No exact reviewed code cell in build JSON");
 return matches[0];
}
export function testnetWallet(value){
 const a=Address.parseFriendly(value.trim());
 check(a.isTestOnly&&a.address.workChain===0,"Use the Testnet-friendly 0Q or kQ address");
 return a.address.toRawString();
}
export function fourWalletRoles(values){
 check(Array.isArray(values)&&values.length===4,"Four Testnet addresses required: seller, manager, buyerA, buyerB");
 const [seller,manager,buyerA,buyerB]=values.map(testnetWallet);
 check(new Set([seller,manager,buyerA,buyerB]).size===4,"Four distinct wallets required");
 return {seller,manager,treasury:manager,sponsor:manager,buyerA,buyerB,walletMode:"four-wallet-zero-fee"};
}
async function main(){
 check(process.getuid()===0&&process.cwd()==="/opt/freegment-nft-auction/contracts/marketplace","Isolated root staging only");
 const parent="/etc/freegment-nft-auction",st=lstatSync(parent);check(st.isDirectory()&&st.uid===0&&(st.mode&0o077)===0,"Private configuration directory required");
 const ac=extractReviewedCode(JSON.parse(readFileSync("build/NFTAuctionV1.json","utf8")),hashes.auction);
 const nc=extractReviewedCode(JSON.parse(readFileSync("build/MockNFTItem.json","utf8")),hashes.nft);
 const args=process.argv.slice(2);
 let roles;
 if(args[0]==="--four-wallets"){
  roles=fourWalletRoles(args.slice(1));
 }else{
  check(args.length===0,"Unknown enrollment arguments");
  const rl=createInterface({input:process.stdin,output:process.stdout});
  roles={};
  try{for(const [key,label] of [["seller","Fresh Testnet seller"],["manager","Testnet manager"],["treasury","Testnet treasury"],["sponsor","Testnet sponsor"],["buyerA","Testnet buyer A"],["buyerB","Testnet buyer B"]])roles[key]=testnetWallet(await rl.question(label+" public address: "));}finally{rl.close()}
  check(new Set(Object.values(roles)).size===6,"Six distinct public addresses required");
 }
 const auctionId=BigInt("0x"+randomBytes(7).toString("hex")).toString();
 check(auctionId!=="0","Generate new auction ID");
 const seeds=[0,1,2].map(()=>randomBytes(32).toString("hex")),cell=beginCell().endCell();
 const validators=seeds.map((seed,i)=>signApprovedStatement(cell,cell.hash().toString("hex"),i,seed).publicKey);
 const p=draftAuctionPolicy({...roles,auctionId,validators},ac,nc,hashes);
 const dir=join(parent,"pilot-draft");mkdirSync(dir,{mode:0o700}); // never overwrite prior keys or draft
 const save=(name,bytes)=>{const f=openSync(join(dir,name),"wx",0o600);try{writeFileSync(f,bytes);fsyncSync(f)}finally{closeSync(f)}};
 save("auction-code.boc",ac.toBoc());save("fixture-code.boc",nc.toBoc());
 seeds.forEach((seed,i)=>save("signer-"+i+".seed.hex",seed+"\n"));
 save("policy.json",JSON.stringify(p,null,2)+"\n");
 const d=openSync(dir,"r");try{fsyncSync(d)}finally{closeSync(d)}
 console.log(JSON.stringify({networkGlobalId:-3,auction:p.auction,nft:p.nft,auctionId:p.auctionId,validators:p.validators,codeHash:p.codeHash,nftCodeHash:p.nftCodeHash,policyFile:join(dir,"policy.json"),executionApproved:false,mayDeploy:false,mayBroadcast:false},null,2));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
