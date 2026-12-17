// Private content-addressed archive. Integrity only, never proof authentication.
import {lstatSync,readFileSync,mkdtempSync,writeFileSync,openSync,closeSync,fsyncSync,renameSync,rmSync,readdirSync} from "node:fs";
import {join,isAbsolute} from "node:path";
import {createHash} from "node:crypto";
const hash=b=>createHash("sha256").update(b).digest("hex");
const need=(x,m)=>{if(!x)throw Error(m)};
const hex=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x);
const MAX_BLOCK=32*1024*1024,MAX_ACCOUNT=8*1024*1024;
const limits=Object.freeze({"buyer-shard.boc":MAX_BLOCK,"admission-shard.boc":MAX_BLOCK,"buyer-masterchain.boc":MAX_BLOCK,"admission-masterchain.boc":MAX_BLOCK,"old-account.boc":MAX_ACCOUNT,"new-account.boc":MAX_ACCOUNT,"current-masterchain.boc":MAX_BLOCK,"current-account-proof.boc":MAX_ACCOUNT,"current-account.boc":MAX_ACCOUNT});
const names=Object.keys(limits).sort();
function directory(path){need(typeof path==="string"&&isAbsolute(path),"Absolute archive directory required");const s=lstatSync(path);need(s.isDirectory()&&!s.isSymbolicLink()&&(s.mode&0o077)===0&&s.uid===process.getuid(),"Private owned archive directory required")}
function sync(path){const fd=openSync(path,"r");try{fsyncSync(fd)}finally{closeSync(fd)}}
function file(path,max){const s=lstatSync(path);need(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&(s.mode&0o077)===0&&s.uid===process.getuid()&&s.size>0&&s.size<=max,"Unsafe archive file");const b=readFileSync(path);need(b.length===s.size,"Archive size changed");return b}
function metadata(m){
 need(m?.networkGlobalId===-3&&typeof m.reviewId==="string"&&/^[0-9a-f-]{36}$/.test(m.reviewId)&&hex(m.historicalEvidenceHash)&&typeof m.head==="string"&&m.head.length<=260,"Invalid archive identity");
 return {networkGlobalId:-3,reviewId:m.reviewId,historicalEvidenceHash:m.historicalEvidenceHash,head:m.head};
}
export function verifyAdmissionArchive({directory:root,archiveHash,expected}={}){
 directory(root);need(hex(archiveHash),"Invalid archive hash");const path=join(root,archiveHash);directory(path);
 const data=file(join(path,"manifest.json"),16384);need(hash(data)===archiveHash,"Archive manifest hash mismatch");
 const m=JSON.parse(data.toString("utf8"));
 need(m.schemaVersion===1&&JSON.stringify(metadata(m.identity))===JSON.stringify(metadata(expected))&&Array.isArray(m.files)&&m.files.length===names.length,"Archive identity mismatch");
 need(JSON.stringify(readdirSync(path).sort())===JSON.stringify([...names,"manifest.json"].sort()),"Unexpected archive files");
 for(let i=0;i<names.length;i++){const n=names[i],f=m.files[i];need(f?.name===n&&hex(f.sha256),"Invalid archive entry");const b=file(join(path,n),limits[n]);need(f.bytes===b.length&&f.sha256===hash(b),"Archive content mismatch")}
 return Object.freeze({archiveHash,integrityMatched:true,mayMarkPaid:false,mayBroadcast:false});
}
export function archiveAdmissionEvidence({directory:root,identity,files}={}){
 directory(root);const id=metadata(identity);
 need(files&&JSON.stringify(Object.keys(files).sort())===JSON.stringify(names),"Complete raw evidence required");
 const entries=names.map(name=>{const b=files[name];need(Buffer.isBuffer(b)&&b.length>0&&b.length<=limits[name],"Invalid raw evidence bytes");return {name,bytes:b.length,sha256:hash(b)}});
 const manifest=Buffer.from(JSON.stringify({schemaVersion:1,identity:id,files:entries})),archiveHash=hash(manifest),dest=join(root,archiveHash),temp=mkdtempSync(join(root,".staging-"));
 try{
  for(const name of names){const path=join(temp,name);writeFileSync(path,files[name],{flag:"wx",mode:0o600});sync(path)}
  const path=join(temp,"manifest.json");writeFileSync(path,manifest,{flag:"wx",mode:0o600});sync(path);sync(temp);
  try{renameSync(temp,dest);sync(root)}catch(e){if(!["EEXIST","ENOTEMPTY"].includes(e?.code))throw e}
  return verifyAdmissionArchive({directory:root,archiveHash,expected:id});
 }finally{rmSync(temp,{recursive:true,force:true})}
}

// Restore only exact content-addressed bytes into a separately owned private
// directory. No overwrite of existing evidence, no external WORM claim.
export function restoreAdmissionArchive({sourceDirectory,destinationDirectory,archiveHash,expected}={}){
 directory(sourceDirectory);directory(destinationDirectory);
 const src=lstatSync(sourceDirectory),dst=lstatSync(destinationDirectory);
 need(src.dev!==dst.dev||src.ino!==dst.ino,"Distinct backup directory required");
 verifyAdmissionArchive({directory:sourceDirectory,archiveHash,expected});
 const path=join(sourceDirectory,archiveHash);
 const raw=Object.fromEntries(names.map(n=>[n,file(join(path,n),limits[n])]));
 const restored=archiveAdmissionEvidence({directory:destinationDirectory,identity:expected,files:raw});
 need(restored.archiveHash===archiveHash,"Restored archive digest mismatch");
 return Object.freeze({archiveHash,integrityMatched:true,restored:true,externalImmutableBackupVerified:false,mayMarkPaid:false,mayBroadcast:false});
}
