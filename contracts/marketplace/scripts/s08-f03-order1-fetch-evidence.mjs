// Fetch exact archived Order 1 TESTNET BOCs and independently check their
// identities. Never signs, publishes tasks, spends funds, or broadcasts.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,existsSync,lstatSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,dirname} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
import {Address,Cell,beginCell,storeAccount,loadAccount,loadShardStateUnsplit} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {assertCompleteProof} from "./v3-testnet-masterchain-proof.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {verifyExactRefundInBlock} from "./v3-testnet-refund-message-binding.mjs";

const VAULT="0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd";
const MC="(-1,8000000000000000,101666015):676A5BE3AAD1FE0335DFF8FDF1F3093F27600D873F0B6CFA74B1B7D04E744576:F6AAA80D06330CD35DE96A1513DB2459DC544DA6092FB6583440C9395A40D32D";
const SHARD="(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9";
const HASH="1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6";
const LT="113481270000025";
const LITE_HASH="adebf64969273862d88d7bc538fcce3ca045da2b64c1c192da4c41afca0643bb";
const digest=b=>createHash("sha256").update(b).digest("hex");

// Immutable artifact IDs and exact ZIP entries from successful archival runs.
// A GitHub API JSON success flag cannot substitute for bytewise checks.
export const ORDER1_ARCHIVES=Object.freeze([
 Object.freeze({id:15560830863,entry:"db/1B/C4/5F/95/1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9.boc",file:"refund-shard.boc",sha256:"1bc45f95dc1fe920d794089ff2090bf83d534fe25961afd67485618041a589b9"}),
 Object.freeze({id:15563710924,entry:"db/F6/AA/A8/0D/F6AAA80D06330CD35DE96A1513DB2459DC544DA6092FB6583440C9395A40D32D.boc",file:"refund-masterchain.boc",sha256:"f6aaa80d06330cd35de96a1513db2459dc544da6092fb6583440c9395a40d32d"}),
 Object.freeze({id:15564465399,entry:"proofchain-server-6.log",file:"refund-masterchain-proof.log",sha256:"cdcbefa37d5a1d2693e0ac957c1ff988fc18da4774387e6eb630fee524e77f20"}),
 Object.freeze({id:15635861019,entry:"verified-c5.boc",file:"verified-c5.boc",sha256:"0dfba313c245b22bef31d6ea6da16589b22db6c46521732ea9860feca73ddee7"})
]);
// The historical bytes are PUBLIC TESTNET proof artifacts and may be checked
// into this repository once, after GitHub Actions downloads and revalidates
// their immutable SHA-256 values. A VPS must not need an Actions API token.
export const VENDORED_ORDER1_DIR=resolve(dirname(fileURLToPath(import.meta.url)),
 "../evidence/s08-f03-order1");
export function readVendoredOrder1Artifact(artifact,{root=VENDORED_ORDER1_DIR}={}){
 if(!artifact||typeof artifact.file!=="string"||
    !/^[a-z0-9][a-z0-9.-]{0,100}$/.test(artifact.file)||
    !/^[a-f0-9]{64}$/.test(artifact.sha256??""))
  throw Error("Invalid pinned TESTNET evidence specification");
 const source=join(root,artifact.file);
 if(!existsSync(source))return null;
 const stat=lstatSync(source);
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size<1||stat.size>1048576)
  throw Error("Unsafe bundled TESTNET evidence file: "+artifact.file);
 const data=readFileSync(source);
 if(digest(data)!==artifact.sha256)
  throw Error("Bundled TESTNET evidence SHA-256 mismatch: "+artifact.file);
 return data;
}
export function extractPinnedArtifact(zip,entry,hash,{maxBytes=1024*1024}={}){
 if(!/^[a-zA-Z0-9_.\/-]+$/.test(entry)||entry.startsWith("/")||entry.split("/").includes(".."))
  throw Error("Unsafe archive entry");
 const buf=execFileSync("unzip",["-p",zip,entry],{maxBuffer:maxBytes,timeout:20000});
 if(buf.length===0||buf.length>maxBytes||digest(buf)!==hash)
  throw Error("GitHub artifact does not match pinned bytes: "+entry);
 return buf;
}
// A stale or revoked token must not poison an otherwise public archive
// download. Do not retry 403/404/429, which are distinct and actionable.
export async function requestPinnedArtifact(url,token,fetchImpl=fetch){
 const headers={Accept:"application/vnd.github+json",
  "X-GitHub-Api-Version":"2022-11-28",
  "User-Agent":"ton-marketplace-testnet-order1-evidence"};
 const request=async auth=>{
  const h={...headers};
  if(auth)h.Authorization="Bearer "+auth;
  return fetchImpl(url,{headers:h,redirect:"follow",signal:AbortSignal.timeout(45000)});
 };
 let response=await request(token);
 if(response.status===401&&token){
  // GitHub can authorize public repository archives without a token.
  // Retry once without the invalid credential, never with fabricated auth.
  response=await request(undefined);
 }
 return response;
}
async function downloadArtifact(id,token,dir,{fetchImpl=fetch}={}){
 if(!/^[0-9]{1,16}$/.test(String(id))||
   (token!==undefined&&(typeof token!=="string"||token.length<12)))
  throw Error("Invalid pinned public GitHub artifact request");
 // Public repository artifacts can be fetched without a personal token
 // where GitHub allows it. Cryptographic pins, not API authentication,
 // establish the evidence identity.
 const response=await requestPinnedArtifact(
  "https://api.github.com/repos/jill0010/ton-marketplace/actions/artifacts/"+id+"/zip",
  token,fetchImpl);
 if(!response.ok)throw Error("Pinned GitHub artifact unavailable: "+id+" HTTP "+response.status);
 const len=Number(response.headers?.get?.("content-length")??0);
 if(!Number.isSafeInteger(len)||len>2*1024*1024)throw Error("Unbounded GitHub artifact download");
 const bytes=Buffer.from(await response.arrayBuffer());
 if(bytes.length<22||bytes.length>2*1024*1024||bytes[0]!==0x50||bytes[1]!==0x4b)
  throw Error("Invalid GitHub ZIP artifact");
 const path=join(dir,id+".zip");writeFileSync(path,bytes,{flag:"wx",mode:0o600});
 return path;
}
export function verifyArchivedOrder1Files(files){
 // The exact historical shard MUST be included by the exact MC block and
 // the MC block MUST trace back to the trusted checkpoint. A pair of
 // matching transaction hashes alone is not authentic finality.
 const mc=readFileSync(files["refund-masterchain.boc"]);
 assertCompleteProof(readFileSync(files["refund-masterchain-proof.log"],"utf8"),MC);
 const descriptor=verifyRefundShardDescriptor(mc,MC,SHARD);
 if(descriptor.exactDescriptorMatched!==true)
  throw Error("Masterchain does not commit to historical refund shard");
 const shard=readFileSync(files["refund-shard.boc"]);
 const tx=getExactTransactionCellFromBlock(shard,{account:VAULT,hash:HASH,lt:LT,shardBlock:SHARD});
 if(tx.transactionCell.hash().toString("hex")!==HASH)
  throw Error("Archived Order 1 Vault transaction mismatch");
 const receipt=verifyExactRefundInBlock(shard,{
  shardBlock:SHARD,
  dispatch:{account:VAULT,lt:LT,hash:HASH},
  receipt:{account:"0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d",
   lt:"113481270000027",hash:"6037d5a92e7d2c001ae8fcf53e86b783953235d7dccce529c1771ae0a50b7347"},
  amountNano:"200000000",
  messageHash:"0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79",
  receiptBodyHash:"d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413"
 });
 if(receipt.exactMessageAndAmountVerified!==true||
    receipt.transactionIncludedInExactBlock!==true||
    receipt.maySign!==false)
  throw Error("Exact on-chain refund message and recipient credit not established");
 return tx.transaction.stateUpdate.newHash;
}
// saveaccount writes StateInit, NOT the full Account cell committed by a
// transaction HASH_UPDATE. Recover the complete Account from the immutable
// shard's post-state instead, and compare that ShardAccount cell byte-for-byte via
// its TON root hash to the archived dispatch transaction post-state.
export function extractVaultPoststateFromShardState({shardStateBytes,shardBlockBytes,expectedHash}){
 const blocks=Cell.fromBoc(shardBlockBytes);
 if(blocks.length!==1||blocks[0].hash().toString("hex")!==
   SHARD.split(":")[1].toLowerCase())
  throw Error("Exact pinned historical refund shard block root required");
 const b=blocks[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==-3)
  throw Error("Not a testnet shard block");
 b.loadRef();b.loadRef();
 const update=b.loadRef();
 if(!update.isExotic||update.bits.length!==552||update.refs.length!==2)
  throw Error("Historical shard-state MerkleUpdate required");
 const u=update.beginParse(true);
 if(u.loadUint(8)!==4)throw Error("Not a MerkleUpdate");
 u.loadBuffer(32);
 const expectedStateHash=u.loadBuffer(32);
 const oldDepth=u.loadUint(16),newDepth=u.loadUint(16);
 const before=u.loadRef(),after=u.loadRef();u.endParse();
 if(!expectedStateHash.equals(after.hash(0))||newDepth!==after.depth(0)||
    oldDepth!==before.depth(0))
  throw Error("Shard-state MerkleUpdate is not internally valid");
 if(!Buffer.isBuffer(shardStateBytes)||shardStateBytes.length<8||
    shardStateBytes.length>64*1024*1024)
  throw Error("Bounded complete ShardState BOC required");
 const roots=Cell.fromBoc(shardStateBytes);
 if(roots.length!==1||roots[0].isExotic||
    !roots[0].hash().equals(expectedStateHash))
  throw Error("Downloaded ShardState root differs from authenticated block state");
 const slice=roots[0].beginParse();
 const state=loadShardStateUnsplit(slice);slice.endParse();
 if(state.globalId!==-3||state.shardId?.workchainId!==0||
    state.seqno!==106856247||!state.accounts)
  throw Error("Unexpected historical testnet ShardState identity");
 const key=BigInt("0x"+Address.parseRaw(VAULT).hash.toString("hex"));
 const leaf=state.accounts.get(key)?.shardAccount;
 if(!leaf?.account||leaf.account.addr.toRawString()!==VAULT||
    leaf.account.storage?.state?.type!=="active"||
    leaf.lastTransactionHash.toString(16).padStart(64,"0")!==HASH||
    leaf.lastTransactionLt!==BigInt(LT))
  throw Error("Vault account or transaction not committed in historical ShardState");
 const account=beginCell().storeBit(true).store(storeAccount(leaf.account)).endCell();
 if(!Buffer.isBuffer(expectedHash)||expectedHash.length!==32||
    !account.hash().equals(expectedHash))
  throw Error("ShardState Vault Account differs from dispatch HASH_UPDATE post-state");
 return account.toBoc();
}
// Some authenticated shard MerkleUpdate BOCs carry the full Account Cell.
// Recover the exact HASH_UPDATE preimage from those bytes before querying
// historical LiteServers; a matching pruned hash is NEVER accepted.
export function recoverVaultAccountCellFromAuthenticatedBlock(shardBlockBytes,expectedHash){
 if(!Buffer.isBuffer(expectedHash)||expectedHash.length!==32)throw Error("Pinned Account hash required");
 const roots=Cell.fromBoc(shardBlockBytes);
 if(roots.length!==1||roots[0].hash().toString("hex")!==SHARD.split(":")[1].toLowerCase())
  throw Error("Authenticated refund shard block required");
 const stack=[roots[0]],seen=new Set();
 while(stack.length){
  const cell=stack.pop();
  if(seen.has(cell))continue;
  seen.add(cell);
  if(seen.size>200000)throw Error("Bounded authenticated shard inspection exceeded");
  if(!cell.isExotic&&cell.hash().equals(expectedHash)){
   const slice=cell.beginParse();
   if(!slice.loadBit())throw Error("Vault Account absent");
   const account=loadAccount(slice);slice.endParse();
   if(account.addr.toRawString()!==VAULT||
      account.storage?.state?.type!=="active")
    throw Error("Account preimage identity mismatch");
   return cell.toBoc();
  }
  for(const child of cell.refs)stack.push(child);
 }
 return null;
}
export function recoverArchivedVaultPoststate({
 binary,config,output,expectedHash,shardBlockFile
}){
 if(!binary||!config||!existsSync(binary)||!existsSync(config)||
    digest(readFileSync(binary))!==LITE_HASH||
    !shardBlockFile||!existsSync(shardBlockFile))
  throw Error("Pinned official TESTNET Lite Client and verified shard block required");
 const temp=mkdtempSync(join(tmpdir(),"f03-state-"));
 try{
  const shardBytes=readFileSync(shardBlockFile);
  const embedded=recoverVaultAccountCellFromAuthenticatedBlock(shardBytes,expectedHash);
  if(embedded){
   writeFileSync(output,embedded,{flag:"wx",mode:0o600});
   return {savedAccountHash:expectedHash.toString("hex"),
     accountRecoveredFromAuthenticatedShardBlock:true};
  }
  for(const index of [6,5,7,4,0,1,2,3]){
   const db=join(temp,"db-"+index);
   mkdirSync(db,{recursive:true,mode:0o700});
   try{
    execFileSync(binary,["-C",config,"-D",db,"-i",String(index),"-t","50",
     "-c","getstate "+SHARD],{
      encoding:"utf8",timeout:62000,maxBuffer:4*1024*1024,
      stdio:["ignore","pipe","pipe"]
    });
    const files=execFileSync("find",[db,"-type","f"],{
     encoding:"utf8",timeout:5000,maxBuffer:65536
    }).trim().split("\n").filter(Boolean);
    for(const file of files){
     const bytes=readFileSync(file);
     if(bytes.length>64*1024*1024||bytes.length<8)continue;
     try{
      const account=extractVaultPoststateFromShardState({
       shardStateBytes:bytes,shardBlockBytes:shardBytes,expectedHash
      });
      writeFileSync(output,account,{flag:"wx",mode:0o600});
      return {savedAccountHash:expectedHash.toString("hex"),serverIndex:index,
       exactShardStateMembershipVerified:true};
     }catch(error){
      // Multiple cached objects may coexist in the -D directory. Only the
      // Account from the correct cryptographically committed root is eligible.
     }
    }
   }catch(error){
    // Historical full ShardStates may be pruned by individual LiteServers.
    // Do not fall back to saving StateInit or fabricating Account metadata.
   }
  }
  throw Error("Full authenticated historical ShardState unavailable or Vault Account not found; no signing");
 }finally{rmSync(temp,{force:true,recursive:true});}
}
export async function collectOrder1Evidence({directory,binary,config,archiveOnly=false,token=process.env.GH_TOKEN||process.env.GITHUB_TOKEN,fetchImpl=fetch}){
 if(!directory||(!archiveOnly&&(!binary||!config)))throw Error("Expected output directory, Lite Client binary and TESTNET configuration");
 mkdirSync(directory,{recursive:true,mode:0o700});
 const work=mkdtempSync(join(tmpdir(),"f03-archives-"));
 const files={};
 try{
  for(const a of ORDER1_ARCHIVES){
   let b=readVendoredOrder1Artifact(a);
   if(b===null){
    // Avoid mysterious HTTP 401s on customer VPSes: when no trusted,
    // time-limited GitHub Actions credential exists, the pinned archive
    // must be published through the repository's verified evidence bundle.
    if(!token)throw Error("Pinned historical evidence missing from repository: "+
     a.file+"; run the existing GitHub evidence vendor workflow");
    const zip=await downloadArtifact(a.id,token,work,{fetchImpl});
    b=extractPinnedArtifact(zip,a.entry,a.sha256);
   }
   const dest=join(directory,a.file);
   writeFileSync(dest,b,{flag:"wx",mode:0o600});files[a.file]=dest;
  }
  const poststate=verifyArchivedOrder1Files(files);
  if(archiveOnly)return {networkGlobalId:-3,orderId:"1",
   archivedBytesVerified:true,masterchainShardBound:true,refundMessageBound:true,
   accountStateRecovered:false,signingApproved:false,broadcastApproved:false};
  const account=join(directory,"vault-poststate-account.boc");
  const recovered=recoverArchivedVaultPoststate({
   binary:resolve(binary),config:resolve(config),output:account,
   expectedHash:poststate,shardBlockFile:files["refund-shard.boc"]
  });
  return {networkGlobalId:-3,orderId:"1",directory,
   archivedBytesVerified:true,masterchainShardBound:true,refundMessageBound:true,
   files:{...files,
   "vault-poststate-account.boc":account},...recovered,signingApproved:false,broadcastApproved:false};
 }finally{rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [directory,binary,config]=process.argv.slice(2);
 const report=await collectOrder1Evidence({directory,binary,config,archiveOnly:binary==="--archive-only"});
 console.log(JSON.stringify(report,null,2));
}
