import test from "node:test";
import assert from "node:assert/strict";
import {withWorkerCleanup} from "../../contracts/marketplace/scripts/worker-cleanup.mjs";
const active=pid=>({child:{pid,exitCode:null,signalCode:null}});
test("cleanup preserves original failure and visits every active worker",async()=>{
 const original=Error("synthetic operation failure"),cleanup=Error("synthetic cleanup failure"),calls=[];
 await assert.rejects(withWorkerCleanup([active(101),active(102),active(103)],async()=>{throw original},pid=>{calls.push(pid);if(pid===101)throw cleanup;if(pid===102)throw Object.assign(Error("gone"),{code:"ESRCH"})}),e=>e instanceof AggregateError&&e.cause===original&&e.errors[0]===original&&e.errors[1]===cleanup);
 assert.deepEqual(calls,[101,102,103]);
});
test("cleanup failure prevents successful result; exited workers skipped",async()=>{
 const calls=[],done={child:{pid:104,exitCode:0,signalCode:null}};
 await assert.rejects(withWorkerCleanup([done,active(101)],async()=>42,pid=>{calls.push(pid);throw Error("cleanup")}),AggregateError);
 assert.deepEqual(calls,[101]);
 assert.equal(await withWorkerCleanup([done],async()=>42,()=>{throw Error("unexpected")}),42);
});
test("original failure is retained if cleanup succeeds",async()=>{
 const original=Error("fixture");await assert.rejects(withWorkerCleanup([active(1)],async()=>{throw original},()=>{}),e=>e===original);
});
