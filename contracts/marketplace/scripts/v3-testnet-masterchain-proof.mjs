// Testnet-only local official Lite Client masterchain proof adapter.
// This verifies a masterchain anchor, NOT transaction inclusion or signing authority.
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {isAbsolute,join} from "node:path";
const PIN="adebf64969273862d88d7bc538fcce3ca045da2b64c1c192da4c41afca0643bb";
// Process-local cache of exact, immutable, successfully authenticated historical anchors only.
// Never persisted or shared between signer processes; no current-state or signing authority.
const verifiedAnchors=new Map();
const checkpoint={seqno:58834988,root_hash:"jHEWFMBqUT4CbdFFby8Bo7W0EvWpn/GwUOI+mxAyMdk=",file_hash:"iYwlpFmaM76gtELoDsOHdGHqrIJLSX67vGcPfQd5Jdc="};
function block(seqno,root,file){
 if(!Number.isSafeInteger(seqno)||seqno<1||seqno>4294967295||! /^[0-9a-f]{64}$/i.test(root)||! /^[0-9a-f]{64}$/i.test(file))throw Error("Invalid masterchain block identity");
 return `(-1,8000000000000000,${seqno}):${root.toUpperCase()}:${file.toUpperCase()}`;
}
export function assertCompleteProof(log,target){
 const clean=log.replace(/\x1b\[[0-9;]*m/g,"");
 if(/failed query:|fatal error|invalid proof|proof[^\r\n]*(?:invalid|error)|error checking|cannot deserialize/i.test(clean))throw Error("Lite Client rejected proof");
 const matches=[...clean.matchAll(/valid complete proof chain: last block is (\(-1,8000000000000000,\d+\):[0-9a-f]{64}:[0-9a-f]{64})(?![0-9a-f])/gi)];
 if(matches.length!==1||matches[0][1].toUpperCase()!==target.toUpperCase())throw Error("Exact complete proof required");
}
// Lite Client emits "fatal error executing command-line queries" after an
// otherwise recoverable LiteServer 602 (pruned historical state). That CLI
// footer is NOT proof that the TON cryptographic verification was rejected.
// Never retry invalid or malformed cryptographic evidence.
export function isRetryableLiteServerProofFailure(error){
 const detail=[error?.message,error?.stdout,error?.stderr]
  .filter(x=>typeof x==="string"||Buffer.isBuffer(x))
  .map(x=>String(x)).join("\n");
 if(/invalid proof|proof chain is invalid|error checking|cannot deserialize|invalid signature|hash mismatch|root hash mismatch/i.test(detail))
  return false;
 const unavailable=/\b(?:Error\s*:\s*602|error(?:\s*code)?\s*[:=]\s*602|state already gc'd|cannot load state|cannot obtain block proof|ETIMEDOUT|timed out|connection (?:closed|reset|refused)|network is unreachable)\b/i;
 // Recovered 602 is emitted alongside a generic fatal CLI footer.
 // Do not mistake a standalone fatal/proof rejection for availability.
 return error?.code==="ETIMEDOUT"||unavailable.test(detail);
}
// Pure selection helper; only the private verified cache is used in the verifier.
// A later head must still be authenticated by a complete official proof.
export function selectTestnetProofSource(checkpoint,targetSeqno,verified){
 let source=checkpoint;
 let height=Number(/^\(-1,8000000000000000,(\d+)\)/.exec(checkpoint)?.[1]);
 for(const a of verified){
  if(a.seqno>height&&a.seqno<targetSeqno){
   source=a.masterchainBlock;height=a.seqno;
  }
 }
 return source;
}
// Each invocation receives its own UID-owned directory. The runtime normally
// derives a shared extraction name from the identical AppImage contents;
// root and the three signer UIDs must never reuse that directory.
export function runPinnedLiteClient(binary,args,options,runner=execFileSync,privateExtraction=process.env.CHANNEL_TESTNET_LITE_EXTRACT_AND_RUN==="1"){
 if(!privateExtraction)return runner(binary,args,options);
 const scratch=mkdtempSync("/tmp/freegment-lite-");
 try{
  const env={...process.env,TMPDIR:scratch,TMP:scratch,TEMP:scratch};
  // Explicit extraction uses the private working directory regardless of
  // whether this pinned runtime honors TMPDIR in extract-and-run mode.
  execFileSync(binary,["--appimage-extract"],{cwd:scratch,env,stdio:["ignore","ignore","pipe"],timeout:60000,maxBuffer:1048576});
  const appdir=join(scratch,"squashfs-root");
  return runner(join(appdir,"AppRun"),args,{...options,cwd:scratch,env:{...env,APPDIR:appdir,APPIMAGE:binary}});
 }finally{rmSync(scratch,{recursive:true,force:true});}
}
export function verifyTestnetMasterchainAnchor({binary,config,seqno,rootHash,fileHash,serverIndex=0,proofTimeoutSeconds,maxServerAttempts}){
 if(proofTimeoutSeconds!==undefined&&(!Number.isSafeInteger(proofTimeoutSeconds)||proofTimeoutSeconds<210||proofTimeoutSeconds>900))throw Error("Invalid bounded proof timeout");
 if(maxServerAttempts!==undefined&&(!Number.isSafeInteger(maxServerAttempts)||maxServerAttempts<1||maxServerAttempts>32))throw Error("Invalid proof server attempt limit");
 if(process.platform!=="linux"||process.arch!=="x64")throw Error("Only pinned Linux x64 binary supported; Windows requires separately verified distribution");
 if(!isAbsolute(binary)||!isAbsolute(config))throw Error("Local absolute paths required");
 if(createHash("sha256").update(readFileSync(binary)).digest("hex")!==PIN)throw Error("Untrusted Lite Client binary");
 const configBytes=readFileSync(config);
 const c=JSON.parse(configBytes.toString("utf8")),init=c.validator?.init_block;
 if(init?.workchain!==-1||init.seqno!==checkpoint.seqno||init.root_hash!==checkpoint.root_hash||init.file_hash!==checkpoint.file_hash)throw Error("Untrusted testnet checkpoint");
 if(!Number.isInteger(serverIndex)||serverIndex<0||serverIndex>=c.liteservers?.length||!Array.isArray(c.liteservers))throw Error("Invalid server index");
 if(seqno<checkpoint.seqno)throw Error("Target predates checkpoint");
 const initial=block(checkpoint.seqno,Buffer.from(checkpoint.root_hash,"base64").toString("hex"),Buffer.from(checkpoint.file_hash,"base64").toString("hex"));
 const target=block(seqno,rootHash,fileHash);
 const scope=JSON.stringify([PIN,binary,config,createHash("sha256").update(configBytes).digest("hex"),initial]);
 const cacheKey=JSON.stringify([scope,target]);
 const cached=verifiedAnchors.get(cacheKey);
 if(cached)return {...cached};
 const source=selectTestnetProofSource(initial,seqno,[...verifiedAnchors.values()].filter(a=>a.scope===scope));
 const sourceHeight=Number(/^\(-1,8000000000000000,(\d+)\)/.exec(source)[1]);
 const deadline=proofTimeoutSeconds??(seqno-sourceHeight>1000000?900:210);
 const failures=[];
 // Each attempt proves the entire requested segment from the original pinned
 // checkpoint or a strictly earlier block already authenticated in THIS process.
 // No partial chain, external proof flag or persisted cache is trusted.
 for(let offset=0;offset<Math.min(c.liteservers.length,maxServerAttempts??c.liteservers.length);offset++){
  const index=(serverIndex+offset)%c.liteservers.length;
  try{
   // The pinned Lite Client is an AppImage. An explicitly selected non-FUSE
   // runtime works under NoNewPrivileges for the automatic settlement service.
   const result=runPinnedLiteClient(binary,["-C",config,"-i",String(index),"-t",String(deadline),"-c","blkproofchain "+source+" "+target],{encoding:"utf8",timeout:(deadline+20)*1000,maxBuffer:32*1024*1024,stdio:["ignore","pipe","pipe"]});
   assertCompleteProof(result,target);
   const verified=Object.freeze({scope,seqno,networkGlobalId:-3,masterchainBlock:target,verifiedServerIndex:index,masterchainProofVerified:true,transactionInclusionVerified:false,maySign:false});
   process.stderr.write("TESTNET authenticated Masterchain segment "+sourceHeight+" -> "+seqno+"\n");
   if(verifiedAnchors.size>=64)verifiedAnchors.delete(verifiedAnchors.keys().next().value);
   verifiedAnchors.set(cacheKey,verified);
   return {...verified};
  }catch(error){
   // A pruned history may be fatal to one LiteServer command, yet be
   // recoverable by another configured TESTNET LiteServer. Cryptographic
   // invalidity never enters this fallback path.
   if(!isRetryableLiteServerProofFailure(error))throw error;
   failures.push(index);
   process.stderr.write("TESTNET masterchain proof unavailable on server "+index+"; trying next configured server\n");
  }
 }
 throw Error("No configured TESTNET Lite Server supplied a complete proof; attempted "+failures.join(","));
}

// Authenticate the EXACT earlier -> later segment, not a cache-selected
// intermediate checkpoint. Both endpoints must be valid independently.
export function verifyTestnetMasterchainContinuity({binary,config,earlier,later,serverIndex=0}={}){
 const parse=id=>{
  const m=/^\(-1,8000000000000000,(\d{1,10})\):([0-9a-f]{64}):([0-9a-f]{64})$/i.exec(id??"");
  if(!m)throw Error("Invalid continuity anchor");
  return {seqno:Number(m[1]),rootHash:m[2],fileHash:m[3]};
 };
 const a=parse(earlier),b=parse(later);
 if(a.seqno>=b.seqno)throw Error("Continuity requires strictly increasing height");
 const first=verifyTestnetMasterchainAnchor({binary,config,serverIndex,...a});
 const last=verifyTestnetMasterchainAnchor({binary,config,serverIndex,...b});
 if(first.masterchainBlock!==block(a.seqno,a.rootHash,a.fileHash)||last.masterchainBlock!==block(b.seqno,b.rootHash,b.fileHash))throw Error("Continuity anchor mismatch");
 const servers=JSON.parse(readFileSync(config,"utf8")).liteservers;
 const timeout=b.seqno-a.seqno>1000000?900:210;
 for(let offset=0;offset<servers.length;offset++){
  const index=(last.verifiedServerIndex+offset)%servers.length;
  try{
   const output=runPinnedLiteClient(binary,["-C",config,"-i",String(index),"-t",String(timeout),"-c","blkproofchain "+first.masterchainBlock+" "+last.masterchainBlock],{encoding:"utf8",timeout:(timeout+20)*1000,maxBuffer:32*1024*1024,stdio:["ignore","pipe","pipe"]});
   assertCompleteProof(output,last.masterchainBlock);
   return Object.freeze({networkGlobalId:-3,earlier:first.masterchainBlock,later:last.masterchainBlock,segmentAuthenticated:true,maySign:false,mayBroadcast:false});
  }catch(e){if(!isRetryableLiteServerProofFailure(e))throw e}
 }
 throw Error("Exact historical-to-current Masterchain segment unavailable");
}
