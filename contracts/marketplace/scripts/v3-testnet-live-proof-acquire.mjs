// Acquire raw CURRENT TON TESTNET LiteServer AccountState proof bytes.
// Data comes from an untrusted HTTP relay; NONE is trusted until existing
// offline checkpoint / exact MC block / shard / ShardAccount verifiers pass.
// No credentials, signatures, funds, transactions or state mutation.
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {createHash} from "node:crypto";
import {Cell} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {verifyNativeVaultContinuity} from "./v3-testnet-native-vault-continuity.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {splitAccountProofRoots} from "./v3-testnet-account-proof-roots.mjs";

const ORIGIN="https://testnet.tonapi.io";
const RAW=/^0:[0-9a-f]{64}$/;
const HEX=/^[0-9a-f]{64}$/i;
export function decodeRawLiteBytes(value){
 if(typeof value!=="string"||value.length<8||value.length>12*1024*1024)
  throw Error("Bounded raw LiteServer BOC required");
 const clean=value.startsWith("0x")?value.slice(2):value;
 const encoded=/^[0-9a-f]+$/i.test(clean)&&clean.length%2===0
  ?Buffer.from(clean,"hex")
  :(() => {
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(clean)||clean.length%4!==0)
     throw Error("Invalid LiteServer byte encoding");
    const b=Buffer.from(clean,"base64");
    if(b.toString("base64")!==clean)throw Error("Noncanonical LiteServer bytes");
    return b;
   })();
 if(encoded.length<8||encoded.length>8*1024*1024)
  throw Error("Raw LiteServer BOC size out of bounds");
 return encoded;
}
function normalizedHash(h){
 if(typeof h!=="string")throw Error("Missing LiteServer hash");
 if(HEX.test(h)&&h.length===64)return h.toLowerCase();
 const b=Buffer.from(h,"base64");
 if(b.length!==32||b.toString("base64")!==h)throw Error("Invalid LiteServer hash");
 return b.toString("hex");
}
function shardHex(v){
 if(typeof v!=="string"||!/^-?[0-9a-fA-F]{1,20}$/.test(v))
  throw Error("Invalid LiteServer shard");
 const n=/^0x/i.test(v)?BigInt(v):/^[0-9A-Fa-f]{16}$/.test(v)
  ?BigInt("0x"+v):BigInt(v);
 if(n<-(1n<<63n)||n>(1n<<64n)-1n)throw Error("Out-of-range shard");
 return BigInt.asUintN(64,n).toString(16).padStart(16,"0").toUpperCase();
}
export function normalizeLiteBlock(obj,workchain){
 if(!obj||obj.workchain!==workchain||
  !Number.isSafeInteger(obj.seqno)||obj.seqno<1)
  throw Error("Invalid LiteServer BlockIdExt");
 return parseLiteBlockId(
  "("+workchain+","+shardHex(String(obj.shard))+","+obj.seqno+"):"+
   normalizedHash(obj.root_hash)+":"+normalizedHash(obj.file_hash),workchain);
}
async function json(path,{fetcher=fetch}={}){
 const url=ORIGIN+path;
 for(let attempt=0;attempt<3;attempt++){
  let res;
  try{
   res=await fetcher(url,{
     method:"GET",headers:{accept:"application/json"},
     redirect:"error",signal:AbortSignal.timeout(22000)
   });
  }catch(error){
   const transient=error?.message==="fetch failed"||error?.name==="TimeoutError"||error?.name==="AbortError";
   if(!transient||attempt===2)throw error;
   await sleep(1000*2**attempt);continue;
  }
  if([429,500,502,503,504].includes(res.status)&&attempt<2){
   await sleep(1000*2**attempt);continue;
  }
  if(res.status!==200)throw Error("Raw TESTNET LiteServer HTTP "+res.status+" at "+path.split("?")[0]);
  const payload=await res.json();
  if(!payload||typeof payload!=="object"||Array.isArray(payload))
   throw Error("Malformed TESTNET LiteServer payload");
  return payload;
 }
 throw Error("Raw TESTNET proof transport unavailable");
}
export async function fetchCurrentTestnetVaultProof({
 account,minMasterchainSeqno,fetcher=fetch
}={}){
 if(!RAW.test(account??"")||!Number.isSafeInteger(minMasterchainSeqno)||
    minMasterchainSeqno<1)
  throw Error("Pinned TESTNET Vault and minimum anchor required");
 const info=await json("/v2/liteserver/get_masterchain_info_ext?mode=0",{fetcher});
 const mc=normalizeLiteBlock(info.last,-1);
 if(info.last.seqno<minMasterchainSeqno||
    !Number.isSafeInteger(info.last_utime)||
    Math.abs(Math.floor(Date.now()/1000)-info.last_utime)>180)
  throw Error("TESTNET masterchain head is stale or below current refund");
 const target="(-1,8000000000000000,"+info.last.seqno+","+
  normalizedHash(info.last.root_hash).toUpperCase()+","+
  normalizedHash(info.last.file_hash).toUpperCase()+")";
 const [accountState,block]=await Promise.all([
  json("/v2/liteserver/get_account_state/"+encodeURIComponent(account)+
    "?target_block="+encodeURIComponent(target),{fetcher}),
  json("/v2/liteserver/get_block/"+encodeURIComponent(target),{fetcher})
 ]);
 if(normalizeLiteBlock(accountState.id,-1)!==mc||
    normalizeLiteBlock(block.id,-1)!==mc)
  throw Error("Raw LiteServer account and Masterchain block refer to different heads");
 const shardBlock=normalizeLiteBlock(accountState.shardblk,0);
 const proof=decodeRawLiteBytes(accountState.proof);
 splitAccountProofRoots(proof);
 const accountStateBytes=decodeRawLiteBytes(accountState.state);
 const stateCells=Cell.fromBoc(accountStateBytes);
 if(stateCells.length!==1||stateCells[0].isExotic)
  throw Error("Current LiteServer Account BOC invalid");
 const mcBytes=decodeRawLiteBytes(block.data);
 const cells=Cell.fromBoc(mcBytes);
 const m=/^.+:([0-9A-F]{64}):([0-9A-F]{64})$/.exec(mc);
 if(cells.length!==1||cells[0].hash().toString("hex")!==m[1].toLowerCase()||
    createHash("sha256").update(mcBytes).digest("hex")!==m[2].toLowerCase())
  throw Error("LiteServer returned a forged or malformed MC block");
 // A native shard proof cannot be replaced with the HTTP account state.
 // The existing Merkle path verifier authenticates proof bytes to this MC BOC.
 return Object.freeze({networkGlobalId:-3,account,masterchainBlock:mc,
  shardBlock,masterchainBytes:mcBytes,accountProofBytes:proof,accountStateBytes,
  independentlyAuthenticated:false,maySign:false,mayBroadcast:false});
}

export async function fetchHistoricalTestnetBlock({blockId,workchain=0,fetcher=fetch}={}){
 if(![-1,0].includes(workchain))throw Error("Invalid historical block workchain");
 const expected=parseLiteBlockId(blockId,workchain);
 const m=/^.+:([0-9A-F]{64}):([0-9A-F]{64})$/.exec(expected);
 const simple=/^\((-1|0),([0-9A-F]{16}),(\d+)\):/.exec(expected);
 const target="("+simple[1]+","+simple[2]+","+simple[3]+","+m[1]+","+m[2]+")";
 const response=await json("/v2/liteserver/get_block/"+encodeURIComponent(target),{fetcher});
 if(normalizeLiteBlock(response.id,workchain)!==expected)
  throw Error("Historical TESTNET shard block locator mismatch");
 const bytes=decodeRawLiteBytes(response.data);
 const cells=Cell.fromBoc(bytes);
 if(cells.length!==1||cells[0].hash().toString("hex")!==m[1].toLowerCase()||
    createHash("sha256").update(bytes).digest("hex")!==m[2].toLowerCase())
  throw Error("Historical TESTNET shard block cryptographic hashes differ");
 return bytes;
}
export async function withLiveTestnetVaultProof({
 statementBoc,policy,expectedCodeHash,proof,local,snapshot,
 fetcher=fetch,verify=verifyNativeVaultContinuity
}={}){
 const s=inspectTestnetStatementBoc(statementBoc);
 // During one-shot staging, four independent native verifiers can inspect
 // the same immutable raw response without four head races. Resident signers
 // always fetch a fresh response themselves (snapshot is absent there).
 const acquired=snapshot??await fetchCurrentTestnetVaultProof({
  account:s.vault,minMasterchainSeqno:s.masterchainSeqno,fetcher
 });
 if(acquired.account!==s.vault||acquired.networkGlobalId!==-3||
    typeof acquired.masterchainBlock!=="string"||
    typeof acquired.shardBlock!=="string"||
    !Buffer.isBuffer(acquired.masterchainBytes)||
    !Buffer.isBuffer(acquired.accountProofBytes))
  throw Error("Current evidence snapshot does not match statement");
 splitAccountProofRoots(acquired.accountProofBytes);
 const dir=mkdtempSync(join(tmpdir(),"v3-current-vault-"));
 try{
  const masterchainBlockFile=join(dir,"masterchain.boc");
  const accountProofFile=join(dir,"account-proof.boc");
  writeFileSync(masterchainBlockFile,acquired.masterchainBytes,{flag:"wx",mode:0o600});
  writeFileSync(accountProofFile,acquired.accountProofBytes,{flag:"wx",mode:0o600});
  return verify({statementBoc,policy,expectedCodeHash,proof,local:{
   ...local,currentProof:{masterchainBlockFile,accountProofFile,
     masterchainBlock:acquired.masterchainBlock,
     shardBlock:acquired.shardBlock}
  }});
 }finally{rmSync(dir,{recursive:true,force:true});}
}
