// S08-05 F03: testnet-only, loopback relay. TLS termination and authentication required.
// This service NEVER owns signer seeds, verifies chain finality, or submits transactions.
import http from "node:http";
import {readFileSync, writeFileSync, renameSync, openSync, closeSync, existsSync} from "node:fs";
import {resolve} from "node:path";
import {timingSafeEqual, createHash} from "node:crypto";
import {aggregateQuorum} from "./v3-independent-signing.mjs";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";
const cap=64*1024;
const hex=/^[0-9a-f]{64}$/;
function tokenMatch(actual, expected) {
  if (typeof actual!=="string"||typeof expected!=="string"||expected.length<32) return false;
  return timingSafeEqual(createHash("sha256").update(actual).digest(),createHash("sha256").update(expected).digest());
}
function statementFromBoc(boc, now, network) {
  // Share the strict decoder with the signer; support schema 2 without
  // relaxing network, commitment or expiry validation.
  return inspectNetworkStatementBoc(boc, network, now).cell;
}
export function createRelay({tokens,trustedKeys,storagePath,networkGlobalId=-3,now=()=>Math.floor(Date.now()/1000)}) {
  if(![-3,-239].includes(networkGlobalId)) throw Error("Unsupported relay network");
  if(!Array.isArray(trustedKeys)||trustedKeys.length!==3||new Set(trustedKeys).size!==3||trustedKeys.some(k=>!hex.test(k))) throw Error("3 pinned public keys required");
  if(!tokens||!tokens.admin||[0,1,2].some(i=>!tokens[i])) throw Error("Separate admin and signer tokens required");
  if(new Set([tokens.admin,tokens[0],tokens[1],tokens[2]]).size!==4) throw Error("Shared token prohibited");
  const path=resolve(storagePath);
  const db=existsSync(path)?JSON.parse(readFileSync(path,"utf8")):{tasks:{}};
  for(const task of Object.values(db.tasks)) {
    const root = task;
    if(networkGlobalId===-239 && root.networkGlobalId!==-239) throw Error("Mainnet relay storage network mismatch");
    if(networkGlobalId===-3 && root.networkGlobalId!==undefined && root.networkGlobalId!==-3) throw Error("Testnet relay storage network mismatch");
  }
  function save() {
    const tmp=path+".tmp-"+process.pid;
    const fd=openSync(tmp,"wx",0o600);
    try {writeFileSync(fd,JSON.stringify(db));}finally{closeSync(fd);}
    renameSync(tmp,path);
  }
  function role(auth) {
    const provided=auth?.startsWith("Bearer ")?auth.slice(7):"";
    if(tokenMatch(provided,tokens.admin)) return "admin";
    for(let i=0;i<3;i++) if(tokenMatch(provided,tokens[i])) return i;
    return null;
  }
  const server=http.createServer(async(req,res)=>{
    const respond=(status,body)=>{res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(body));};
    try {
      const who=role(req.headers.authorization);
      if(who===null) return respond(401,{error:"unauthorized"});
      const url=new URL(req.url,"http://localhost");
      if(req.method==="GET"&&url.pathname==="/health") return respond(200,{ok:true});
      if(req.method==="GET"&&url.pathname==="/tasks"&&who!=="admin") {
        return respond(200,{tasks:Object.entries(db.tasks).filter(([,t])=>t.expiresAt>now()&&!t.packets[who]).map(([id,t])=>({id,statementBoc:t.statementBoc,statementHash:t.statementHash,expiresAt:t.expiresAt}))});
      }
      if(req.method==="GET"&&url.pathname==="/ready"&&who==="admin"){
        const ready=Object.entries(db.tasks).filter(([,t])=>t.expiresAt>now()&&[0,1,2].every(i=>t.packets[i])).map(([id,t])=>({id,expiresAt:t.expiresAt}));
        return respond(200,{tasks:ready});
      }
      if(req.method!=="POST") return respond(404,{error:"unknown endpoint"});
      let body="";for await(const chunk of req){body+=chunk;if(body.length>cap) throw Error("body too large");}
      const data=JSON.parse(body);
      if(url.pathname==="/tasks"&&who==="admin"){
        const statement=statementFromBoc(data.statementBoc, now(), networkGlobalId);
        const hash=statement.hash().toString("hex");
        if(hash!==data.statementHash||!hex.test(hash)) throw Error("statement mismatch");
        const root=statement.beginParse();root.loadUint(32);root.loadUint(16);root.loadInt(32);root.loadRef();root.loadRef();root.loadRef();
        const result=root.loadRef().beginParse();root.endParse();
        if(result.loadUint(8)!==1) throw Error("success statement required");
        result.loadUintBig(256);result.loadUintBig(256);result.loadCoins();result.loadUint(32);
        const exp=Number(result.loadUintBig(64));result.loadUint(32);result.endParse();
        if(exp<=now()||exp>now()+900) throw Error("expired or oversized expiry");
        if(db.tasks[hash]) throw Error("duplicate task");
        db.tasks[hash]={statementBoc:data.statementBoc,statementHash:hash,expiresAt:exp,networkGlobalId,packets:{}};
        save();return respond(201,{id:hash});
      }
      if(url.pathname==="/packets"&&typeof who==="number"){
        if(!hex.test(data.id)||!db.tasks[data.id]) throw Error("unknown task");
        const task=db.tasks[data.id];
        if(task.expiresAt<=now()) throw Error("expired task");
        if(task.packets[who]) throw Error("already signed");
        const packet=data.packet;
        if(packet?.index!==who||packet.statementHash!==data.id||packet.publicKey!==trustedKeys[who]) throw Error("signer binding mismatch");
        // Cryptographic check before persistence: construct a 3-packet bundle with the same
        // candidate packet only for its signature verification; full quorum is checked later.
        // Use Node Ed25519 verification directly to avoid trusting relay input.
        const {createPublicKey,verify}=await import("node:crypto");
        const key=createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),Buffer.from(packet.publicKey,"hex")]),format:"der",type:"spki"});
        if(typeof packet.signature!=="string"||! /^[0-9a-f]{128}$/.test(packet.signature)||!verify(null,Buffer.from(data.id,"hex"),key,Buffer.from(packet.signature,"hex"))) throw Error("invalid signature");
        task.packets[who]=packet;save();
        return respond(200,{accepted:true,collected:Object.keys(task.packets).length});
      }
      if(url.pathname==="/assemble"&&who==="admin"){
        if(!hex.test(data.id)||!db.tasks[data.id]) throw Error("unknown task");
        const task=db.tasks[data.id];
        if(task.expiresAt<=now()) throw Error("expired task");
        const statement=statementFromBoc(task.statementBoc, now(), networkGlobalId);
        const packets=[0,1,2].map(i=>task.packets[i]);
        if(packets.some(p=>!p)) throw Error("missing signatures");
        const bundle=aggregateQuorum(statement,trustedKeys,packets);
        return respond(200,{statementBoc:task.statementBoc,signatureBundleBoc:bundle.toBoc().toString("base64"),statementHash:data.id});
      }
      return respond(403,{error:"forbidden"});
    }catch(e){return respond(400,{error:e.message});}
  });
  return server;
}
if(process.argv[1]&&import.meta.url===new URL("file://"+resolve(process.argv[1])).href) {
  const tokens={admin:process.env.V3_RELAY_ADMIN_TOKEN,0:process.env.V3_RELAY_SIGNER_0_TOKEN,1:process.env.V3_RELAY_SIGNER_1_TOKEN,2:process.env.V3_RELAY_SIGNER_2_TOKEN};
  const trustedKeys=JSON.parse(readFileSync(process.env.V3_RELAY_PUBLIC_KEYS_FILE,"utf8"));
  const server=createRelay({tokens,trustedKeys,storagePath:process.env.V3_RELAY_DB_FILE});
  server.listen(8787,"127.0.0.1",()=>console.log("Testnet relay ready on 127.0.0.1:8787 (TLS reverse proxy required)"));
}
