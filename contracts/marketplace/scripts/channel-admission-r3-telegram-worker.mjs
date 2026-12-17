// Separate fixture worker. Own ephemeral key, local pinned policy and
// read responses. Never accepts real bot credentials or arbitrary API calls.
import {generateKeyPairSync,sign,randomUUID} from "node:crypto";
import {lstatSync,fstatSync,openSync,closeSync,readFileSync,constants} from "node:fs";
import {join,isAbsolute} from "node:path";
import {inspectTelegramPolicy,inspectTelegramRequest,collectR3TelegramObservation,telegramObservationBytes} from "./channel-admission-r3-telegram-observers.mjs";
const need=(v,m)=>{if(!v)throw Error(m)},clock=()=>Math.floor(Date.now()/1000);
const [root,idx,sourceId,botId]=process.argv.slice(2),index=Number(idx);
need(typeof process.send==="function"&&process.argv.length===6&&["0","1"].includes(idx)&&isAbsolute(root),"fixture IPC");
const d=lstatSync(root);need(d.isDirectory()&&!d.isSymbolicLink()&&d.uid===process.getuid()&&(d.mode&0o077)===0,"private directory");
function readFile(n){
 const fd=openSync(join(root,n),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{const s=fstatSync(fd);need(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>0&&s.size<=65536,"private file");const b=readFileSync(fd);need(b.length===s.size&&fstatSync(fd).size===s.size,"file changed");return JSON.parse(b.toString("utf8"))}finally{closeSync(fd)}
}
const {publicKey,privateKey}=generateKeyPairSync("ed25519"),identity={index,sourceId,botId,publicKey:publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex")};
let busy=false;
process.send({kind:"ready",identity});
process.on("message",async m=>{
 if(busy){process.send({kind:"quarantined"});return}
 busy=true;
 try{
  need(m&&Object.keys(m).sort().join(",")==="op,requestHash"&&m.op==="observe","read-only fixture operation");
  const policy=readFile("policy.json"),request=readFile("request.json"),p=inspectTelegramPolicy(policy);
  need(JSON.stringify(p.observers[index])===JSON.stringify(identity)&&inspectTelegramRequest(policy,request,clock())===m.requestHash,"local pin");
  const fixture=readFile("reads.json");need(Array.isArray(fixture)&&fixture.length===12,"bounded fixture reads");
  let offset=0;
  const read=async(method,args)=>{const row=fixture[offset++];need(row&&row.method===method&&JSON.stringify(row.args)===JSON.stringify(args),"read scope");return row.result};
  const observation=await collectR3TelegramObservation({policy,request,index,observationId:randomUUID(),read,clock});
  need(offset===fixture.length,"unused reads");
  const signature=sign(null,telegramObservationBytes({policy,request,observation,now:clock()}),privateKey).toString("hex");
  process.send({kind:"observation",packet:{observation,signature}});
 }catch{process.send({kind:"quarantined"})}finally{busy=false}
});
process.on("disconnect",()=>process.exit(0));
