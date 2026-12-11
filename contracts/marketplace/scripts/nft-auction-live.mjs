// Read-only live Testnet proof acquisition. Indexer output is only a locator;
// observeAuction independently checks the native proofs and original transaction.
import {Address,Cell,Dictionary,loadDepthBalanceInfo} from "@ton/core";
import {mkdtempSync,writeFileSync,rmSync,readFileSync,lstatSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {fetchCurrentTestnetVaultProof,fetchHistoricalTestnetBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {splitAccountProofRoots} from "./v3-testnet-account-proof-roots.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {observeAuction,persistAuctionCandidate} from "./nft-auction-observer.mjs";
const check=(v,m)=>{if(!v)throw Error(m)};
const RAW=/^0:[a-f0-9]{64}$/;
const hash=h=>{if(typeof h==="string"&&/^[a-f0-9]{64}$/i.test(h))return h.toLowerCase();const b=Buffer.from(h??"","base64");check(b.length===32&&b.toString("base64")===h,"Invalid locator hash");return b.toString("hex")};
const save=(dir,name,bytes)=>{const p=join(dir,name);writeFileSync(p,bytes,{mode:0o600,flag:"wx"});return p};
// Extract the untrusted dictionary leaf locator. Native verification later
// rechecks its hash, LT, account path and both Merkle proof roots.
export function extractAuctionAccountLocator(proof,address){
 check(RAW.test(address??""),"Invalid auction account");
 const {shardStateProofBoc}=splitAccountProofRoots(proof),root=Cell.fromBase64(shardStateProofBoc).refs[0];
 check(root&&!root.isExotic&&root.refs[1]&&!root.refs[1].isExotic,"Missing shard account dictionary");
 const entries=Dictionary.load(Dictionary.Keys.BigUint(256),{parse(s){loadDepthBalanceInfo(s);s.loadRef();return {lastTransactionHash:s.loadUintBig(256).toString(16).padStart(64,"0"),lastTransactionLt:s.loadUintBig(64).toString()}},serialize(){throw Error("Read only")}},root.refs[1].beginParse());
 const entry=entries.get(BigInt("0x"+address.slice(2)));check(entry&&entry.lastTransactionLt!=="0","No account locator");return entry;
}
export function selectAuctionTransaction(rows,address,pin){
 check(Array.isArray(rows)&&RAW.test(address??""),"Invalid transaction locator list");
 const matches=rows.filter(t=>{try{return Address.parse(t.account).toRawString()===address&&String(t.lt)===pin.lastTransactionLt&&hash(t.hash)===pin.lastTransactionHash}catch{return false}});
 check(matches.length===1,"Exact NFT transfer locator unavailable or ambiguous");return matches[0];
}
async function lookup(get,w,shard,seq){
 check(Number.isSafeInteger(seq)&&seq>0&&/^[a-f0-9]{16}$/i.test(shard),"Invalid block locator");
 const x=await get("/api/v2/lookupBlock",{workchain:w,shard:BigInt.asIntN(64,BigInt("0x"+shard)).toString(),seqno:seq});
 check(x.ok===true&&x.result?.workchain===w&&x.result.seqno===seq,"Block lookup mismatch");
 return parseLiteBlockId("("+w+","+shard+","+seq+"):"+hash(x.result.root_hash)+":"+hash(x.result.file_hash),w);
}
async function acquireTransfer(address,pin,get,fetcher,dir){
 const res=await get("/api/v3/transactions",{account:address,start_lt:pin.lastTransactionLt,end_lt:pin.lastTransactionLt,limit:10});
 const row=selectAuctionTransaction(res.transactions,address,pin);
 check(row.block_ref?.workchain===0,"Wrong transaction workchain");
 const mc=await lookup(get,-1,"8000000000000000",row.mc_block_seqno),shardBlock=await lookup(get,0,row.block_ref.shard,row.block_ref.seqno);
 const m=/^\(-1,8000000000000000,(\d+)\):([A-F0-9]{64}):([A-F0-9]{64})$/.exec(mc);check(m,"Bad MC locator");
 return {account:address,lt:pin.lastTransactionLt,hash:pin.lastTransactionHash,shardBlock,masterchainSeqno:Number(m[1]),masterchainRootHash:m[2].toLowerCase(),masterchainFileHash:m[3].toLowerCase(),blockFile:save(dir,"nft-transfer-block.boc",await fetchHistoricalTestnetBlock({blockId:shardBlock,fetcher}))};
}
export async function withLiveAuctionProof(policy,local,consume){
 check(policy?.networkGlobalId===-3&&RAW.test(policy.auction??"")&&RAW.test(policy.nft??"")&&policy.auction!==policy.nft,"Pinned Testnet auction required");
 const dir=mkdtempSync(join(tmpdir(),"freegment-auction-"));
 try{
  // The raw reader memoizes get_masterchain_info_ext and exact block bytes,
  // so the second account is fetched at the same head, not a new moving head.
  const {fetcher}=createFixtureRawReader(),{get}=createFixtureLocatorReader();
  const minMasterchainSeqno=policy.minMasterchainSeqno??1;
  const a=await fetchCurrentTestnetVaultProof({account:policy.auction,minMasterchainSeqno,fetcher});
  const n=await fetchCurrentTestnetVaultProof({account:policy.nft,minMasterchainSeqno,fetcher});
  check(a.masterchainBlock===n.masterchainBlock&&a.masterchainBytes.equals(n.masterchainBytes),"Accounts at differing heads");
  const account=(x,label)=>({...extractAuctionAccountLocator(x.accountProofBytes,x.account),shardBlock:x.shardBlock,accountBocFile:save(dir,label+"-account.boc",x.accountStateBytes),accountProofFile:save(dir,label+"-proof.boc",x.accountProofBytes)});
  const auction=account(a,"auction"),nft=account(n,"nft");
  const transfer=await acquireTransfer(policy.nft,nft,get,fetcher,dir);
  const proof={networkGlobalId:-3,masterchainBlock:a.masterchainBlock,masterchainBlockFile:save(dir,"mc.boc",a.masterchainBytes),auction,nft:{account:nft,transfer}};
  return await consume(proof,observeAuction(policy,proof,local));
 }finally{rmSync(dir,{recursive:true,force:true})}
}
export async function liveAuctionObservation(policy,local,journal){
 return withLiveAuctionProof(policy,local,async (_proof,r)=>{
  let created=0;for(const task of r.plan.tasks)if(persistAuctionCandidate(journal,task))created++;
  return {state:r.plan.state,auction:r.snapshot.auction,chainTime:r.snapshot.chainTime,created,tasks:r.plan.tasks.length,maySign:false,mayBroadcast:false};
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [policyFile,journal]=process.argv.slice(2);check(isAbsolute(policyFile??"")&&isAbsolute(journal??""),"Absolute policy and journal required");
 const st=lstatSync(policyFile);check(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0&&st.size<=1048576,"Private pinned policy required");
 const policy=JSON.parse(readFileSync(policyFile,"utf8"));
 console.log(JSON.stringify(await liveAuctionObservation(policy,{binary:"/opt/ton-lite-client/lite-client",config:"/opt/ton-lite-client/testnet-global.config.json"},journal)));
}
