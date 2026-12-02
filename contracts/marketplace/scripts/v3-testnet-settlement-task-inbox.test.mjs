import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync,chmodSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {processTestnetSettlementInbox} from "./v3-testnet-settlement-task-inbox.mjs";

const token="testnet-admin-"+"x".repeat(40);
const policy={networkGlobalId:-3,mode:"review-task-producer",orders:{"12":{orderId:"12"}}};
const candidate={kind:"testnet-settlement-candidate/v1",fields:{orderId:"12"}};

test("inbox forwards pinned candidate to unsigned relay enqueue without local signer files",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-inbox-"));
 try{
  writeFileSync(join(dir,"12.json"),JSON.stringify(candidate),{mode:0o600});
  let calls=0;
  const results=await processTestnetSettlementInbox({inbox:dir,policy,token,enqueue:async options=>{
    calls++;
    assert.equal(options.fields.orderId,"12");
    assert.deepEqual(options.expected,policy.orders["12"]);
    assert.equal(options.token,token);
    return {id:"aa".repeat(32),orderId:"12",duplicate:false,maySign:false,mayBroadcast:false};
  }});
  assert.equal(calls,1);
  assert.deepEqual(results,[{orderId:"12",queued:true,duplicate:false}]);
 }finally{rmSync(dir,{force:true,recursive:true});}
});

test("inbox rejects candidate with forged identity, unpinned order or unsafe permissions",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-inbox-"));
 try{
  writeFileSync(join(dir,"12.json"),JSON.stringify({...candidate,fields:{orderId:"13"}}),{mode:0o600});
  writeFileSync(join(dir,"13.json"),JSON.stringify({...candidate,fields:{orderId:"13"}}),{mode:0o600});
  const never=async()=>{throw Error("No enqueue allowed");};
  let results=await processTestnetSettlementInbox({inbox:dir,policy,token,enqueue:never});
  assert.equal(results.length,2);
  assert.ok(results.every(r=>!r.queued));
  writeFileSync(join(dir,"12.json"),JSON.stringify(candidate));
  chmodSync(join(dir,"12.json"),0o666);
  results=await processTestnetSettlementInbox({inbox:dir,policy,token,enqueue:never});
  assert.match(results.find(r=>r.orderId==="12").error,/Unsafe/);
  await assert.rejects(processTestnetSettlementInbox({inbox:dir,
    policy:{networkGlobalId:-239,mode:"review-task-producer",orders:{}},token,enqueue:never}));
 }finally{rmSync(dir,{force:true,recursive:true});}
});
