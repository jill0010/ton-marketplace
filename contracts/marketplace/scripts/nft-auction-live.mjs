// Read-only live Testnet proof acquisition. Indexer output is only a locator;
// observeAuction independently checks the native proofs and original transaction.
import {Address,Cell,Dictionary,loadDepthBalanceInfo,loadAccount} from "@ton/core";
import {mkdtempSync,writeFileSync,rmSync,readFileSync,lstatSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {fetchCurrentTestnetVaultProof,fetchHistoricalTestnetBlock} from "./v3-testnet-live-proof-acquire.mjs";
import {splitAccountProofRoots} from "./v3-testnet-account-proof-roots.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {createFixtureRawReader} from "./channel-testnet-fixture-raw-reader.mjs";
import {createFixtureLocatorReader} from "./channel-testnet-fixture-locators.mjs";
import {observeAuction,persistAuctionCandidate,decodeAuctionStorage,failedNftHistoryHop,bindNftHistoryTransaction,MAX_NFT_HISTORY} from "./nft-auction-observer.mjs";
import {prepareAuctionHistory} from "./nft-auction-observer.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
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
async function acquireTransfer(address,pin,get,fetcher,dir,index){
 const res=await get("/api/v3/transactions",{account:address,start_lt:pin.lastTransactionLt,end_lt:pin.lastTransactionLt,limit:10});
 const row=selectAuctionTransaction(res.transactions,address,pin);
 return acquireAuctionTransactionLocator(address,row,get,fetcher,dir,"nft-transfer-block-"+index);
}
export async function acquireAuctionTransactionLocator(address,row,get,fetcher,dir,label){
 check(RAW.test(address)&&Address.parse(row.account).toRawString()===address&&row.block_ref?.workchain===0&&/^[1-9][0-9]{0,19}$/.test(String(row.lt))&&/^[a-z0-9-]+$/.test(label),"Wrong transaction locator");
 const pin={lastTransactionLt:String(row.lt),lastTransactionHash:hash(row.hash)};
 const mc=await lookup(get,-1,"8000000000000000",row.mc_block_seqno),shardBlock=await lookup(get,0,row.block_ref.shard,row.block_ref.seqno);
 const m=/^\(-1,8000000000000000,(\d+)\):([A-F0-9]{64}):([A-F0-9]{64})$/.exec(mc);check(m,"Bad MC locator");
 return {account:address,lt:pin.lastTransactionLt,hash:pin.lastTransactionHash,shardBlock,masterchainSeqno:Number(m[1]),masterchainRootHash:m[2].toLowerCase(),masterchainFileHash:m[3].toLowerCase(),blockFile:save(dir,label+".boc",await fetchHistoricalTestnetBlock({blockId:shardBlock,fetcher}))};
}
export async function withLiveAuctionProof(policy,local,consume,{receiptHistory=[]}={}){
 check(policy?.networkGlobalId===-3&&RAW.test(policy.auction??"")&&RAW.test(policy.nft??"")&&policy.auction!==policy.nft,"Pinned Testnet auction required");
 check(Array.isArray(receiptHistory)&&(receiptHistory.length===0||(policy.fixtureOnly===true&&local.chronologicalReadOnly===true)),"Receipt history requires private chronological verification");
 const dir=mkdtempSync(join(tmpdir(),"freegment-auction-"));
 try{
  // The raw reader memoizes get_masterchain_info_ext and exact block bytes,
  // so the second account is fetched at the same head, not a new moving head.
  const {fetcher}=createFixtureRawReader(),{get}=createFixtureLocatorReader();
  const minMasterchainSeqno=policy.minMasterchainSeqno??1;
  let a=await fetchCurrentTestnetVaultProof({account:policy.auction,minMasterchainSeqno,fetcher});
  let n=await fetchCurrentTestnetVaultProof({account:policy.nft,minMasterchainSeqno,fetcher});
  check(a.masterchainBlock===n.masterchainBlock&&a.masterchainBytes.equals(n.masterchainBytes),"Accounts at differing heads");
  const account=(x,label)=>({...extractAuctionAccountLocator(x.accountProofBytes,x.account),shardBlock:x.shardBlock,accountBocFile:save(dir,label+"-account.boc",x.accountStateBytes),accountProofFile:save(dir,label+"-proof.boc",x.accountProofBytes)});
  let auction=account(a,"auction"),nft=account(n,"nft");
  // Untrusted state only selects what evidence to fetch, never authorizes it.
  const as=Cell.fromBoc(a.accountStateBytes)[0].beginParse();check(as.loadBit(),"Absent auction");
  const ac=loadAccount(as);check(ac.storage.state.type==="active"&&ac.storage.state.state.data,"Missing auction data");
  const s=decodeAuctionStorage(ac.storage.state.state.data);
  const history=[];let transfer;
  if(!(policy.fixtureOnly===true&&s.state===0)&&!s.quarantined&&![0,4,6,8,10].includes(s.state)){
   let pin={...nft,postStateHash:Cell.fromBoc(n.accountStateBytes)[0].hash().toString("hex")};
   // Separate bounded reader: historical blocks cannot exhaust the current
   // account snapshot cache. Every locator is verified again by observeAuction.
   const historical=createFixtureRawReader().fetcher;
   for(let i=0;i<=MAX_NFT_HISTORY;i++){
    const locator=await acquireTransfer(policy.nft,pin,get,historical,dir,i);
    const result=getExactTransactionCellFromBlock(readFileSync(locator.blockFile),{account:policy.nft,lt:pin.lastTransactionLt,hash:pin.lastTransactionHash,shardBlock:locator.shardBlock,networkGlobalId:-3});
    const tx=bindNftHistoryTransaction(result,pin);
    if(tx.description?.aborted!==true){transfer=locator;break}
    check(policy.fixtureOnly===true&&i<MAX_NFT_HISTORY,"NFT history traversal bound or policy exceeded");
    pin=failedNftHistoryHop(tx,pin);history.push(locator);
   }
   check(transfer,"No historical NFT transfer candidate");
  }
  // Read-only business cycle: authenticate immutable historical transactions
  // oldest first, before refreshing the moving head. Never accept a changed
  // NFT history or skip any current account proof.
  check(receiptHistory.length===0||transfer,"Receipt verification requires NFT history");
  if(local.chronologicalReadOnly===true&&transfer){
   process.stderr.write("AUCTION historical proof preparation: "+(history.length+1+receiptHistory.length)+" transactions\n");
   prepareAuctionHistory(policy,[...history,transfer],local,undefined,receiptHistory);
   process.stderr.write("AUCTION refreshing current account proofs\n");
   const fresh=createFixtureRawReader().fetcher;
   a=await fetchCurrentTestnetVaultProof({account:policy.auction,minMasterchainSeqno,fetcher:fresh});
   n=await fetchCurrentTestnetVaultProof({account:policy.nft,minMasterchainSeqno,fetcher:fresh});
   check(a.masterchainBlock===n.masterchainBlock&&a.masterchainBytes.equals(n.masterchainBytes),"Refreshed accounts at differing heads");
   const next=account(n,"nft-fresh");
   check(next.lastTransactionHash===nft.lastTransactionHash&&next.lastTransactionLt===nft.lastTransactionLt,"NFT history changed during observation; retry read-only cycle");
   auction=account(a,"auction-fresh");nft=next;
  }
  const proof={networkGlobalId:-3,masterchainBlock:a.masterchainBlock,masterchainBlockFile:save(dir,"mc.boc",a.masterchainBytes),auction,nft:{account:nft,transfer,history}};
  return await consume(proof,observeAuction(policy,proof,local));
 }finally{rmSync(dir,{recursive:true,force:true})}
}
export async function liveAuctionObservation(policy,local,journal){
 return withLiveAuctionProof(policy,local,async (_proof,r)=>{
  let created=0;for(const task of r.plan.tasks)if(persistAuctionCandidate(journal,task))created++;
  return {state:r.plan.state,auction:r.snapshot.auction,chainTime:r.snapshot.chainTime,nftHistoryHops:_proof.nft.history?.length??0,created,tasks:r.plan.tasks.length,refundBidIds:r.plan.tasks.filter(t=>t.kind==="refund").map(t=>t.bidId),maySign:false,mayBroadcast:false};
 });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [policyFile,journal]=process.argv.slice(2);check(isAbsolute(policyFile??"")&&isAbsolute(journal??""),"Absolute policy and journal required");
 const st=lstatSync(policyFile);check(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0&&st.size<=1048576,"Private pinned policy required");
 const policy=JSON.parse(readFileSync(policyFile,"utf8"));
 console.log(JSON.stringify(await liveAuctionObservation(policy,{binary:"/opt/ton-lite-client/lite-client",config:"/opt/ton-lite-client/testnet-global.config.json"},journal)));
}
