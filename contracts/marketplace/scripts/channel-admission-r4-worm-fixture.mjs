// In-memory model of an external versioned object-lock service.
// Capabilities model role separation, not actual cloud IAM or persistence.
import {randomBytes} from "node:crypto";
import {inspectR4Trust,checkR4Retention,sha256} from "./channel-admission-r4-evidence-manifest.mjs";
const need=(v,m)=>{if(!v)throw Error(m)};
export function createR4WormFixture({trust,clock}){
 inspectR4Trust(trust);need(typeof clock==="function","clock");
 const objects=new Map();
 const version=()=>randomBytes(32).toString("hex");
 const get=(key,versionId)=>{const r=objects.get(key)?.find(x=>x.versionId===versionId);need(r,"exact object version missing");return r};
 const meta=r=>Object.freeze({storeId:trust.storeId,key:r.key,versionId:r.versionId,size:r.body.length,sha256:sha256(r.body),mode:r.mode,retainUntil:r.retainUntil,versioning:true,objectLockEnabled:true});
 function put({key,body,mode,retainUntil,createdAt},createOnly){
  need(typeof key==="string"&&/^r4\/(evidence|manifest)\/[a-f0-9]{64}\/[A-Za-z0-9_.-]{1,128}$/.test(key)&&Buffer.isBuffer(body)&&body.length>0&&body.length<=128*1024&&mode==="COMPLIANCE","locked write only");
  checkR4Retention(createdAt,retainUntil,clock());need(createdAt===clock(),"fixture write time");
  const rows=objects.get(key)??[];need(!createOnly||!rows.length,"conditional create denied");
  const r={key,versionId:version(),body:Buffer.from(body),mode,retainUntil};rows.push(r);objects.set(key,rows);return meta(r);
 }
 // Neither writer nor reader receives deletion, retention modification or
 // the other role's methods. Admin models provider versions, not app access.
 const writer=Object.freeze({roleId:trust.writerId,storeId:trust.storeId,putLockedObject:x=>put(x,true)});
 const reader=Object.freeze({roleId:trust.readerId,storeId:trust.storeId,headVersion:({key,versionId})=>meta(get(key,versionId)),readVersion:({key,versionId})=>Buffer.from(get(key,versionId).body)});
 const admin=Object.freeze({roleId:trust.adminId,storeId:trust.storeId,createLaterVersion:x=>put(x,false),
  deleteVersion:({key,versionId})=>{const r=get(key,versionId);need(clock()>=r.retainUntil,"COMPLIANCE retention active");objects.set(key,objects.get(key).filter(x=>x!==r))},
  shortenRetention:({key,versionId,retainUntil})=>{const r=get(key,versionId);need(Number.isSafeInteger(retainUntil)&&retainUntil>=r.retainUntil,"COMPLIANCE cannot shorten");r.retainUntil=retainUntil}
 });
 return Object.freeze({writer,reader,admin});
}
