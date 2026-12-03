// S08-05 F03: Debian single-VPS read-only startup preflight.
// Run locally on the VPS as root BEFORE enabling services. Never output seeds,
// tokens or their hashes. This checks already-enrolled Ed25519 signer identities;
// it does not generate keys, sign statements or broadcast transactions.
import {readFileSync,statSync} from "node:fs";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
const BASE="ton-v3-testnet-";
const HEX=/^[0-9a-f]{64}$/;
const PKCS8=Buffer.from("302e020100300506032b657004220420","hex");
const requiredRelay=["V3_RELAY_ADMIN_TOKEN","V3_RELAY_SIGNER_0_TOKEN",
 "V3_RELAY_SIGNER_1_TOKEN","V3_RELAY_SIGNER_2_TOKEN",
 "V3_RELAY_PUBLIC_KEYS_FILE","V3_RELAY_DB_FILE"];
function fail(message){throw Error("Single-VPS preflight: "+message);}
function readJson(path){
 try{return JSON.parse(readFileSync(path,"utf8"));}
 catch{fail("missing/invalid JSON: "+path);}
}
function nonWorldWritable(path){
 const mode=statSync(path).mode;
 if(mode&0o022)fail("insecure group/world writable path: "+path);
}
function env(path){
 const out={};
 const content=readFileSync(path,"utf8");
 nonWorldWritable(path);
 for(const line of content.split(/\r?\n/)){
  const s=line.trim(); if(!s||s.startsWith("#"))continue;
  const m=/^([A-Z][A-Z0-9_]*)=(.*)$/.exec(s);
  if(!m)fail("invalid systemd environment syntax: "+path);
  if(m[1] in out)fail("duplicate environment key in "+path);
  out[m[1]]=m[2].replace(/^["']|["']$/g,"");
 }
 return out;
}
function checkedSecret(value,path,key){
 if(typeof value!=="string"||value.length<32||/\s/.test(value)||value.includes("..."))
  fail("missing/placeholder token "+key+" in "+path);
}
export function verifySingleVpsConfiguration(){
 const root="/etc";
 if(process.platform!=="linux"||process.getuid?.()!==0)
  fail("run on Debian VPS as root");
 const conf=(part)=>root+"/"+BASE+part;
 const relayDir=conf("relay"),settlementDir=conf("settlement");
 const rel=env(relayDir+"/service.env");
 for(const key of requiredRelay)
  if(typeof rel[key]!=="string"||!rel[key])fail("missing relay setting "+key);
 const tokens=[rel.V3_RELAY_ADMIN_TOKEN,...[0,1,2].map(i=>rel["V3_RELAY_SIGNER_"+i+"_TOKEN"])];
 tokens.forEach((value,i)=>checkedSecret(value,relayDir+"/service.env",i));
 if(new Set(tokens).size!==4)fail("relay tokens must be distinct");
 for(const key of ["V3_RELAY_PUBLIC_KEYS_FILE","V3_RELAY_DB_FILE"])
  if(!isAbsolute(rel[key]))fail("non-absolute relay path "+key);
 if(rel.V3_RELAY_PUBLIC_KEYS_FILE!==relayDir+"/public-keys.json")
  fail("relay public key path must be pinned");
 if(rel.V3_RELAY_DB_FILE!=="/var/lib/ton-v3-testnet-relay/tasks.json")
  fail("relay database path must be pinned");
 const keys=readJson(rel.V3_RELAY_PUBLIC_KEYS_FILE);
 if(!Array.isArray(keys)||keys.length!==3||new Set(keys).size!==3||
   keys.some(k=>typeof k!=="string"||!HEX.test(k)))
  fail("three distinct existing Ed25519 public keys required");
 const settleEnv=env(settlementDir+"/service.env");
 if(settleEnv.V3_RELAY_ADMIN_TOKEN!==rel.V3_RELAY_ADMIN_TOKEN)
  fail("settlement admin token does not match relay");
 const settle=readJson(settlementDir+"/worker.json");
 if(settle.networkGlobalId!==-3||
   !["assemble-only","testnet-submit"].includes(settle.mode)||
   JSON.stringify(settle.trustedKeys)!==JSON.stringify(keys)||
   !/^0:[0-9a-f]{64}$/.test(settle.marketplace??"")||
   !Number.isSafeInteger(settle.epoch)||settle.epoch<1)
  fail("settlement worker keys, marketplace, epoch or network mismatch");
 if(settle.mode==="testnet-submit"&&(
    !isAbsolute(settle.actonBinary??"")||
    !/^0:[0-9a-f]{64}$/.test(settle.authorizedSender??"")||
    !/^0:[0-9a-f]{64}$/.test(settle.owner??"")||
    (settle.authorizedSender!==settle.owner&&
     settle.authorizedSender!==settle.marketplace)))
  fail("submission requires locally pinned Acton binary and authorized sender");
 const signerModes=[];
 for(let i=0;i<3;i++){
  const dir=conf("signer-"+i),cfg=readJson(dir+"/worker.json");
  if(cfg.networkGlobalId!==-3||cfg.signerIndex!==i||
     !["single-vps-testnet-review","single-vps-testnet-signing"].includes(cfg.mode))
   fail("signer "+i+" has invalid testnet mode");
  signerModes.push(cfg.mode);
  const e=env(dir+"/service.env");
  if(e.V3_SIGNER_RELAY_TOKEN!==rel["V3_RELAY_SIGNER_"+i+"_TOKEN"])
   fail("signer "+i+" relay token mismatch");
  // A pre-existing seed is optional in review-only mode. If present, enforce
  // exact identity binding; NEVER create or display the secret.
  let seed;
  try{seed=readFileSync(dir+"/seed.hex","utf8").trim();}
  catch(err){if(err.code!=="ENOENT")throw err;}
  if(seed===undefined && cfg.mode==="single-vps-testnet-signing")
   fail("signer "+i+" signing mode requires an enrolled private seed");
  if(seed!==undefined){
   nonWorldWritable(dir+"/seed.hex");
   if(!HEX.test(seed))fail("invalid existing signer "+i+" seed format");
   const privateKey=createPrivateKey({key:Buffer.concat([PKCS8,Buffer.from(seed,"hex")]),format:"der",type:"pkcs8"});
   const derived=createPublicKey(privateKey).export({format:"der",type:"spki"}).subarray(-32).toString("hex");
   if(derived!==keys[i])fail("signer "+i+" does not match enrolled public key");
  }
 }
 if(new Set(signerModes).size!==1)
  fail("mixed signing/review modes are prohibited");
 const signingEnabled=signerModes[0]==="single-vps-testnet-signing";
 return Object.freeze({networkGlobalId:-3,signerCount:3,publicKeysMatched:true,
  serviceRoles:5,reviewOnly:!signingEnabled,signingEnabled,broadcastEnabled:settle.mode==="testnet-submit"});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==2)fail("no CLI arguments permitted");
 const report=verifySingleVpsConfiguration();
 console.log(JSON.stringify(report));
}
