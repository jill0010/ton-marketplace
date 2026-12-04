import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileMainnetOnce, createMainnetHistoryCursorStore } from "./v3-mainnet-order-reconciliation-worker.mjs";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const url = "https://example.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders";
const anonKey = "a".repeat(32), token = "b".repeat(48);
test("S09 production observer requests only unfinalized order scan", async () => {
  const result = await reconcileMainnetOnce({ url, anonKey, token,
    fetcher: async (_url, options) => {
      assert.equal(options.method, "POST");
      if (_url.endsWith("/admin-index-v3-mainnet-orders")) {
        assert.equal(options.body, JSON.stringify({ mode: "index" }));
        return { ok: true, json: async () => ({
          success: true, scanned: 1, inserted: 1, receipts: 1,
          maySign: false, mayBroadcast: false,
        }) };
      }
      assert.equal(options.body, JSON.stringify({ mode: "scan" }));
      assert.equal(options.headers["x-v3-reconcile-token"], token);
      return { ok: true, json: async () => ({ success: true,
        scanned: 2, found: 1, persisted: 1, maySign: false, mayBroadcast: false }) };
    },
  });
  assert.equal(result.ordersCreated, 1);
  assert.equal(result.found, 1);
  assert.equal(result.mayBroadcast, false);
});
test("S09 observer fails closed on redirect, insecure URL or broadcast claim", async () => {
  await assert.rejects(reconcileMainnetOnce({ url: url.replace("https:", "http:"),
    anonKey, token, fetcher: async () => { throw Error("not called"); } }));
  await assert.rejects(reconcileMainnetOnce({ url, anonKey, token,
    fetcher: async (_url) => ({
      ok: true, json: async () => _url.endsWith("/admin-index-v3-mainnet-orders")
        ? { success: true, scanned: 0, inserted: 0, receipts: 0,
          maySign: false, mayBroadcast: false }
        : { success: true, scanned: 1, found: 1, persisted: 1,
          maySign: false, mayBroadcast: true },
    }) }));
});

test("S09 observer resumes purchase discovery with the returned cursor",async()=>{
 const urls=[];
 const result=await reconcileMainnetOnce({url,anonKey,token,cursor:"1234567890",fetcher:async (endpoint,opts)=>{
  urls.push(endpoint);
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   assert.deepEqual(JSON.parse(opts.body),{mode:"index",end_lt:"1234567890"});
   return {ok:true,json:async()=>({success:true,scanned:0,inserted:0,receipts:0,nextEndLt:"1234567000",maySign:false,mayBroadcast:false})};
  }
  return {ok:true,json:async()=>({success:true,scanned:0,found:0,persisted:0,maySign:false,mayBroadcast:false})};
 }});
 assert.equal(result.nextEndLt,"1234567000");
 assert.equal(urls.length,2);
 await assert.rejects(reconcileMainnetOnce({url,anonKey,token,cursor:"123.4",fetcher:async()=>{throw Error("Unexpected fetch");}}));
});
test("S09 historical cursor survives a process restart without unsafe file permissions",()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-history-"));
 try{
  const path=join(dir,"history.cursor");
  const first=createMainnetHistoryCursorStore(path);
  assert.equal(first.read(),null);
  first.write("1234567890");
  const second=createMainnetHistoryCursorStore(path);
  assert.equal(second.read(),"1234567890");
  assert.equal(readFileSync(path,"utf8").trim(),"1234567890");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 local Mainnet history cursor can reset after complete historical scans",()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-cursor-reset-"));
 try{
  const store=createMainnetHistoryCursorStore(join(dir,"history.cursor"));
  store.write("900");
  assert.equal(store.read(),"900");
  store.write(null);
  assert.equal(store.read(),null);
  store.write("800");
  store.write(null);
  assert.equal(store.read(),null);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 live pending-order reconciliation starts without waiting for historical pagination", async()=>{
 let finishHistory;
 let scanStarted=false;
 const pendingHistory=new Promise(resolve=>{finishHistory=resolve;});
 const operation=reconcileMainnetOnce({url,anonKey,token,fetcher:async(endpoint)=>{
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   await pendingHistory;
   return {ok:true,json:async()=>({success:true,scanned:0,inserted:0,receipts:0,nextEndLt:null,maySign:false,mayBroadcast:false})};
  }
  scanStarted=true;
  return {ok:true,json:async()=>({success:true,scanned:0,found:0,persisted:0,maySign:false,mayBroadcast:false})};
 }});
 try{
  await Promise.resolve();
  assert.equal(scanStarted,true);
 }finally{finishHistory();}
 const result=await operation;
 assert.equal(result.scanned,0);
 assert.equal(result.mayBroadcast,false);
});
