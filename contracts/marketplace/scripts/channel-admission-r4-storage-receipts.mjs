// R4 B: challenge-bound storage receipts and a restrictive policy model.
// A signed fixture policy is not proof of real cloud IAM configuration.
import {createPublicKey,verify,randomBytes,sign} from "node:crypto";
import {inspectR4Trust,sha256,checkR4Retention,minRetention,maxRetention,r4Flags} from "./channel-admission-r4-evidence-manifest.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x)&&!/^0+$/.test(x);
const id=x=>typeof x==="string"&&/^[a-z][a-z0-9_-]{2,39}$/.test(x);
const exact=(x,k)=>need(x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join(",")===[...k].sort().join(","),"unexpected fields");
const bytes=(domain,...x)=>Buffer.from(JSON.stringify(["freegment:r4:NON_EXECUTABLE:"+domain+":v1",...x]));
export function verifyR4Detached(key,b,s){
 need(hex(key)&&typeof s==="string"&&/^[a-f0-9]{128}$/.test(s)&&verify(null,b,createPublicKey({key:Buffer.from("302a300506032b6570032100"+key,"hex"),format:"der",type:"spki"}),Buffer.from(s,"hex")),"receipt/signature authentication");
}
export const r4BFlags=Object.freeze({...r4Flags,productionReceiptAuthorityVerified:false,productionEncryptionCustodyVerified:false,productionStoragePolicyVerified:false});
export function inspectR4StorageTrust(t){
 exact(t,["archiveTrust","receiptKey","keyServiceId","sealRoleId","openRoleId","keyVersion"]);
 const archiveHash=inspectR4Trust(t.archiveTrust),a=t.archiveTrust;
 need(hex(t.receiptKey)&&![a.manifestKey,a.reviewKey].includes(t.receiptKey)&&[t.keyServiceId,t.sealRoleId,t.openRoleId].every(id)&&new Set([a.storeId,a.writerId,a.readerId,a.adminId,t.keyServiceId,t.sealRoleId,t.openRoleId]).size===7&&Number.isInteger(t.keyVersion)&&t.keyVersion>=1&&t.keyVersion<=32,"independent role pins");
 return sha256(bytes("storage-trust",archiveHash,t.receiptKey,t.keyServiceId,t.sealRoleId,t.openRoleId,t.keyVersion));
}
// Exact allowlist, deny all other operations. Descriptive fixture policy,
// not executable IAM JSON or a claim that a provider enforces these rules.
export function expectedR4StoragePolicy(trust){
 const t=inspectR4StorageTrust(trust),a=trust.archiveTrust;
 return {schemaVersion:1,fixtureOnly:true,trustHash:t,storeId:a.storeId,versioning:"Enabled",objectLockEnabled:true,mode:"COMPLIANCE",minimumRetention:minRetention,maximumRetention:maxRetention,publicAccess:"blocked",transport:"TLS_REQUIRED",encryptionAtRest:"required",defaultDeny:true,roles:[
  {id:a.writerId,allow:["create_locked_if_absent"]},
  {id:a.readerId,allow:["head_exact_version","read_exact_version"]},
  {id:a.adminId,allow:["inspect_configuration"]},
  {id:trust.sealRoleId,allow:["seal_fixture_evidence"]},
  {id:trust.openRoleId,allow:["open_fixture_evidence"]}
 ]};
}
function canonical(x){if(Array.isArray(x))return x.map(canonical);if(x&&Object.getPrototypeOf(x)===Object.prototype)return Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));return x}
export function inspectR4StoragePolicy(trust,policy){
 need(JSON.stringify(canonical(policy))===JSON.stringify(canonical(expectedR4StoragePolicy(trust))),"storage policy differs");
 return sha256(bytes("storage-policy",canonical(policy)));
}
const nonce=()=>randomBytes(32).toString("hex");
function requestBytes({trust,policy,request}){
 const policyHash=inspectR4StoragePolicy(trust,policy),a=trust.archiveTrust;
 exact(request,["operation","roleId","nonce","key","versionId","size","sha256","createdAt","retainUntil","issuedAt"]);
 need(hex(request.nonce)&&Number.isSafeInteger(request.issuedAt)&&request.issuedAt>0,"challenge");
 const op=request.operation;
 need(["policy","put","head","read"].includes(op)&&request.roleId===(op==="put"?a.writerId:a.readerId),"operation role");
 if(op==="policy"){need([request.key,request.versionId,request.size,request.sha256,request.createdAt,request.retainUntil].every(x=>x===null),"policy request")}
 else{
  need(typeof request.key==="string"&&/^r4\/(evidence|manifest)\/[a-f0-9]{64}\/[A-Za-z0-9_.-]{1,128}$/.test(request.key),"object key");
  if(op==="put"){need(request.versionId===null&&Number.isSafeInteger(request.size)&&request.size>0&&request.size<=128*1024&&hex(request.sha256)&&request.createdAt===request.issuedAt,"put identity");checkR4Retention(request.createdAt,request.retainUntil,request.issuedAt)}
  else need(hex(request.versionId)&&[request.size,request.sha256,request.createdAt,request.retainUntil].every(x=>x===null),"exact version only");
 }
 return bytes("storage-request",policyHash,request.operation,request.roleId,request.nonce,request.key,request.versionId,request.size,request.sha256,request.createdAt,request.retainUntil,request.issuedAt);
}
export function r4StorageReceiptBytes({trust,policy,request,receipt,now}){
 const requestHash=sha256(requestBytes({trust,policy,request})),policyHash=inspectR4StoragePolicy(trust,policy);
 exact(receipt,["requestHash","policyHash","issuedAt","metadata"]);
 need(receipt.requestHash===requestHash&&receipt.policyHash===policyHash&&Number.isSafeInteger(now)&&Number.isSafeInteger(receipt.issuedAt)&&receipt.issuedAt>=request.issuedAt&&receipt.issuedAt<=now&&now-request.issuedAt<=15,"receipt challenge or freshness");
 let m=receipt.metadata;
 if(request.operation==="policy")need(m===null,"policy response");
 else{
  exact(m,["storeId","key","versionId","size","sha256","mode","retainUntil","versioning","objectLockEnabled"]);
  need(m.storeId===trust.archiveTrust.storeId&&m.key===request.key&&hex(m.versionId)&&Number.isSafeInteger(m.size)&&m.size>0&&m.size<=128*1024&&hex(m.sha256)&&m.mode==="COMPLIANCE"&&m.versioning===true&&m.objectLockEnabled===true&&Number.isSafeInteger(m.retainUntil)&&m.retainUntil>now,"locked metadata");
  if(request.operation==="put")need(m.size===request.size&&m.sha256===request.sha256&&m.retainUntil>=request.retainUntil,"put receipt mismatch");
  else need(m.versionId===request.versionId,"read version mismatch");
  m=[m.storeId,m.key,m.versionId,m.size,m.sha256,m.mode,m.retainUntil,m.versioning,m.objectLockEnabled];
 }
 return bytes("storage-receipt",requestHash,policyHash,receipt.issuedAt,m);
}
// Fixture provider wraps the earlier WORM model. Receipt key held only by
// provider closure, never returned. No live provider or network involved.
export function createR4ReceiptProvider({trust,store,privateKey,clock}){
 const policy=expectedR4StoragePolicy(trust),policyHash=inspectR4StoragePolicy(trust,policy),used=new Set();
 return Object.freeze({exchange(request,body){
  const now=clock(),b=requestBytes({trust,policy,request});
  need(request.issuedAt<=now&&now-request.issuedAt<=15&&!used.has(request.nonce)&&used.size<4096,"repeated or expired provider challenge");
  used.add(request.nonce);
  let metadata=null,data=null;
  if(request.operation==="put"){
   need(Buffer.isBuffer(body)&&body.length===request.size&&sha256(body)===request.sha256,"provider input body");
   metadata=store.writer.putLockedObject({key:request.key,body,mode:"COMPLIANCE",createdAt:request.createdAt,retainUntil:request.retainUntil});
  }else{
   need(body===undefined,"unexpected body");
   if(request.operation!=="policy"){
    const q={key:request.key,versionId:request.versionId};metadata=store.reader.headVersion(q);
    if(request.operation==="read")data=store.reader.readVersion(q);
   }
  }
  const receipt={requestHash:sha256(b),policyHash,issuedAt:now,metadata},signature=sign(null,r4StorageReceiptBytes({trust,policy,request,receipt,now}),privateKey).toString("hex");
  return {receipt,signature,policy:request.operation==="policy"?structuredClone(policy):null,data};
 }});
}
// Adapter verifies receipts before exposing existing A storage interfaces.
// A fresh signed policy check is mandatory at adapter initialization.
export function createR4AuthenticatedStorage({trust,exchange,clock}){
 inspectR4StorageTrust(trust);need(typeof exchange==="function"&&typeof clock==="function","receipt transport");
 const policy=expectedR4StoragePolicy(trust),a=trust.archiveTrust;
 function call(operation,fields={},body){
  const request={operation,roleId:operation==="put"?a.writerId:a.readerId,nonce:nonce(),key:null,versionId:null,size:null,sha256:null,createdAt:null,retainUntil:null,issuedAt:clock(),...fields};
  const r=exchange(request,body);exact(r,["receipt","signature","policy","data"]);
  verifyR4Detached(trust.receiptKey,r4StorageReceiptBytes({trust,policy,request,receipt:r.receipt,now:clock()}),r.signature);
  if(operation==="policy"){inspectR4StoragePolicy(trust,r.policy);need(r.data===null,"policy data");return null}
  need(r.policy===null,"unexpected policy");
  if(operation==="read"){need(Buffer.isBuffer(r.data)&&r.data.length===r.receipt.metadata.size&&sha256(r.data)===r.receipt.metadata.sha256,"signed body mismatch");return Buffer.from(r.data)}
  need(r.data===null,"unexpected response bytes");return r.receipt.metadata;
 }
 call("policy");
 return Object.freeze({writer:Object.freeze({roleId:a.writerId,storeId:a.storeId,putLockedObject(x){
  need(x.mode==="COMPLIANCE"&&Buffer.isBuffer(x.body),"locked put");return call("put",{key:x.key,size:x.body.length,sha256:sha256(x.body),createdAt:x.createdAt,retainUntil:x.retainUntil},x.body);
 }}),reader:Object.freeze({roleId:a.readerId,storeId:a.storeId,headVersion:q=>call("head",{key:q.key,versionId:q.versionId}),readVersion:q=>call("read",{key:q.key,versionId:q.versionId})})});
}
