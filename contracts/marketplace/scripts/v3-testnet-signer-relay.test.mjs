import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
import {createRelay} from "./v3-testnet-signer-relay.mjs";

test("3/3 relay separates tasks, signatures, expiry, and assembly without seeds",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"v3-relay-"));
  const seeds=[0,1,2].map(()=>randomBytes(32).toString("hex"));
  const time=1796100000;
  const statement=buildV3SettlementStatement({
    marketplace:"0:"+ "11".repeat(32),vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),
    orderId:1,principal:"200000000",operationId:1,queryId:1,
    dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
    receiptTransactionHash:"66".repeat(32),receiptMessageHash:"77".repeat(32),
    masterchainSeqno:1,expiresAt:time+300,epoch:1
  });
  const hash=statement.hash().toString("hex");
  const packets=seeds.map((seed,i)=>signApprovedStatement(statement,hash,i,seed));
  const tokens={admin:"admin-"+ "a".repeat(40),0:"signer0-"+ "0".repeat(40),1:"signer1-"+ "1".repeat(40),2:"signer2-"+ "2".repeat(40)};
  const server=createRelay({tokens,trustedKeys:packets.map(p=>p.publicKey),storagePath:join(dir,"relay.json"),now:()=>time});
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const base="http://127.0.0.1:"+server.address().port;
  const call=async(role,path,method="GET",body)=>{
    const response=await fetch(base+path,{method,headers:{authorization:"Bearer "+tokens[role],"content-type":"application/json"},body:body&&JSON.stringify(body)});
    return {status:response.status,body:await response.json()};
  };
  try {
    assert.equal((await call(0,"/health")).status,200);
    assert.equal((await fetch(base+"/tasks")).status,401);
    assert.equal((await call(0,"/tasks","POST",{})).status,403);
    const prepared={statementBoc:statement.toBoc().toString("base64"),statementHash:hash};
    assert.equal((await call("admin","/tasks","POST",prepared)).status,201);
    assert.equal((await call("admin","/tasks","POST",prepared)).status,400);
    assert.equal((await call(2,"/tasks")).body.tasks.length,1);
    assert.equal((await call(1,"/packets","POST",{id:hash,packet:packets[0]})).status,400);
    assert.equal((await call(0,"/packets","POST",{id:hash,packet:{...packets[0],signature:"00".repeat(64)}})).status,400);
    assert.equal((await call("admin","/assemble","POST",{id:hash})).status,400);
    for(let i=0;i<3;i++)assert.equal((await call(i,"/packets","POST",{id:hash,packet:packets[i]})).status,200);
    assert.equal((await call(0,"/packets","POST",{id:hash,packet:packets[0]})).status,400);
    assert.equal((await call(0,"/tasks")).body.tasks.length,0);
    const assembled=await call("admin","/assemble","POST",{id:hash});
    assert.equal(assembled.status,200);
    assert.equal(assembled.body.statementHash,hash);
    assert.equal(typeof assembled.body.signatureBundleBoc,"string");
  }finally{
    await new Promise(resolve=>server.close(resolve));
    rmSync(dir,{recursive:true,force:true});
  }
});
