// Single synthetic fixture only. No private-key access in Node.
// Prepare/verify the exact body before an operator-controlled wallet send.
import {Address,Cell,Dictionary} from "@ton/core";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
import {prepareChannelDecision} from "./channel-settlement-assembly.mjs";
import {validateFixtureFields,verifyArchivedFixture} from "./channel-testnet-fixture-settlement.mjs";
import {reconstructFixture} from "./verify-existing-channel-testnet-fixture.mjs";
import {readFileSync,lstatSync,openSync,writeFileSync,fsyncSync,closeSync,mkdirSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {dirname,isAbsolute,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const assert=(x,m)=>{if(!x)throw Error(m)};
const pin=verifyArchivedFixture();
const now=()=>Math.floor(Date.now()/1000);
const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
const LOCK="/var/lib/ton-channel-testnet-fixture/48514785071.submitting.json";
const APPROVAL="--approve-single-testnet-settlement-48514785071";
function readJson(path,limit){
 assert(isAbsolute(path),"Absolute JSON path required");
 const stat=lstatSync(path);assert(stat.isFile()&&stat.size>0&&stat.size<=limit,"Invalid JSON file");
 return JSON.parse(readFileSync(path,"utf8"));
}
export function inspectFixtureSettlement(result,candidate,time=now()){
 assert(result?.quorumVerified===true&&result.networkGlobalId===-3&&result.vault===pin.vault&&result.orderId===pin.orderId&&result.syntheticFixtureOnly===true&&result.mayBroadcast===false,"Wrong fixture settlement");
 assert(typeof result.bodyBoc==="string"&&result.bodyBoc.length<65536,"Missing signed body");
 const roots=Cell.fromBoc(Buffer.from(result.bodyBoc,"base64"));assert(roots.length===1,"Unexpected body roots");
 const body=roots[0].beginParse();assert(body.loadUint(32)===0x43480102,"Wrong opcode");
 const statement=body.loadRef(),bundle=body.loadRef();body.endParse();
 const d=statement.beginParse();assert(d.loadUint(32)===0x43484431&&d.loadInt(32)===-3,"Wrong decision domain");
 const vault=d.loadAddress().toRawString(),id=d.loadUintBig(128).toString(16).padStart(32,"0");
 const orderId=id.slice(0,8)+"-"+id.slice(8,12)+"-"+id.slice(12,16)+"-"+id.slice(16,20)+"-"+id.slice(20);
 const fields={networkGlobalId:-3,vault,orderId,evidenceHash:d.loadBuffer(32).toString("hex"),outcome:d.loadUint(8),costsNano:d.loadCoins().toString(),expiresAt:Number(d.loadUintBig(64))};d.endParse();
 validateFixtureFields(fields,time);
 assert(fields.expiresAt===result.expiresAt&&fields.expiresAt>time+120,"Decision too near expiration");
 const prepared=prepareChannelDecision(candidate,fields,time);
 assert(prepared.statementHash===result.statementHash&&statement.hash().toString("hex")===result.statementHash&&prepared.statementBoc===statement.toBoc().toString("base64"),"Signed statement differs");
 const data=candidate.stateInit.data.beginParse();data.loadRef();data.loadRef();
 const keys=data.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));
 const trusted=[0,1,2].map(i=>keys.get(i).toString(16).padStart(64,"0"));
 const b=bundle.beginParse(),sigs=b.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());b.endParse();
 assert(sigs.size===3,"Exactly three signatures required");
 const packets=[0,1,2].map(i=>{assert(sigs.has(i),"Missing signer");const x=sigs.get(i).beginParse(),signature=x.loadBuffer(64).toString("hex");x.endParse();return {index:i,statementHash:prepared.statementHash,publicKey:trusted[i],signature}});
 assert(aggregateQuorum(statement,trusted,packets).hash().equals(bundle.hash()),"Invalid quorum");
 return {statementHash:prepared.statementHash,expiresAt:fields.expiresAt,networkGlobalId:-3,vault,orderId,quorumVerified:true,mayBroadcast:false};
}
async function main(){
 const [mode,approval,settlementPath,previousPath,acton]=process.argv.slice(2);
 assert(approval===APPROVAL&&["inspect","submit"].includes(mode),"Explicit single TESTNET approval required");
 const previous=readJson(previousPath,70*1024*1024),code=Cell.fromBoc(Buffer.from(previous.codeBoc,"base64"));
 assert(code.length===1,"Invalid fixture code");
 const candidate=reconstructFixture(code[0]),record=readJson(settlementPath,1024*1024);
 const checked=inspectFixtureSettlement(record,candidate);
 if(mode==="inspect"){console.log(JSON.stringify(checked,null,2));return;}
 // Submission is permitted only from a new coordinated run, after all three
 // local signers have verified the current state; do not use an expired artifact.
 assert(process.getuid()===0&&isAbsolute(acton)&&lstatSync(acton).isFile(),"Explicit local Acton executable required");
 assert(existsSync(join(ROOT,"wallets.toml")),"Configure isolated Testnet deployer wallet first");
 mkdirSync(dirname(LOCK),{recursive:true,mode:0o700});
 const fd=openSync(LOCK,"wx",0o600);
 try{writeFileSync(fd,JSON.stringify({...checked,submittedOrUnknown:true,lockedAt:now()}));fsyncSync(fd)}finally{closeSync(fd)}
 // Lock survives any error. Never automatically retry a possible wallet send.
 const env={...process.env,CHANNEL_FIXTURE_SETTLEMENT_APPROVED:"true",CHANNEL_FIXTURE_NETWORK:"-3",CHANNEL_FIXTURE_SETTLEMENT_BODY:record.bodyBoc,CHANNEL_FIXTURE_SETTLEMENT_HASH:BigInt("0x"+checked.statementHash).toString(),CHANNEL_FIXTURE_SETTLEMENT_EXPIRY:String(checked.expiresAt)};
 try{
  const output=execFileSync(acton,["script","scripts/channel-testnet-fixture-submit.tolk","--net","testnet"],{cwd:ROOT,env,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:210000,maxBuffer:1024*1024});
  assert(output.includes("CHANNEL_FIXTURE_SETTLEMENT_DISPATCH_OBSERVED: true"),"Dispatch unconfirmed");
  console.log(JSON.stringify({...checked,dispatchObserved:true,recipientReceiptsVerified:false,mayBroadcast:false},null,2));
 }catch{throw Error("Submission uncertain or rejected. Durable lock retained; read-only reconciliation required. Never retry.")}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
