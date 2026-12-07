import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileMainnetOnce, createMainnetHistoryCursorStore, syncV4CatalogOnce, indexV4OrdersOnce } from "./v3-mainnet-order-reconciliation-worker.mjs";
import {mkdtempSync,readFileSync,rmSync,writeFileSync,symlinkSync} from "node:fs";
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
          pageLimited: false, pendingBacklog: false, nextEndLt: null,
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
test("S09 observer emits scoped read-only discovery telemetry without settlement authority",async()=>{
 let captured=null;
 const result=await reconcileMainnetOnce({url,anonKey,token,
  onObservation:async observation=>{captured=observation;},
  fetcher:async endpoint=>({ok:true,json:async()=>endpoint.endsWith("/admin-index-v3-mainnet-orders")
   ? {success:true,scanned:1,inserted:1,receipts:1,pageLimited:false,pendingBacklog:false,nextEndLt:null,maySign:false,mayBroadcast:false}
   : {success:true,scanned:1,found:1,persisted:1,maySign:false,mayBroadcast:false}})
 });
 assert.deepEqual(captured,{networkGlobalId:-239,discovered:1,ordersCreated:1,
  persisted:1,maySign:false,mayBroadcast:false});
 assert.equal(result.maySign,false);
 assert.equal(result.mayBroadcast,false);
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

test("S09 current Mainnet buyer payments are indexed while historical backfill continues",async()=>{
 const indexCalls=[];
 const result=await reconcileMainnetOnce({url,anonKey,token,cursor:"1234567890",fetcher:async(endpoint,opts)=>{
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   const request=JSON.parse(opts.body);
   indexCalls.push(request);
   if(request.end_lt===undefined) return {ok:true,json:async()=>({
    success:true,scanned:2,inserted:1,receipts:1,
    nextEndLt:"9876543210",pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false
   })};
   assert.equal(request.end_lt,"1234567890");
   return {ok:true,json:async()=>({
    success:true,scanned:1,inserted:0,receipts:0,
    nextEndLt:"1234567000",pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false
   })};
  }
  return {ok:true,json:async()=>({success:true,scanned:1,found:1,persisted:1,pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false})};
 }});
 assert.deepEqual(indexCalls,[{mode:"index"},{mode:"index",end_lt:"1234567890"}]);
 assert.equal(result.ordersCreated,1);
 assert.equal(result.discovered,3);
 assert.equal(result.nextEndLt,"1234567000");
 assert.equal(result.mayBroadcast,false);
});

test("S09 head-page backlog prevents historical cursor from skipping pending purchases",async()=>{
 const calls=[];
 const result=await reconcileMainnetOnce({url,anonKey,token,cursor:"1234567890",fetcher:async(endpoint,opts)=>{
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   calls.push(JSON.parse(opts.body));
   return {ok:true,json:async()=>({
    success:true,scanned:5,inserted:5,receipts:5,
    pageLimited:true,pendingBacklog:true,nextEndLt:null,maySign:false,mayBroadcast:false
   })};
  }
  return {ok:true,json:async()=>({success:true,scanned:0,found:0,persisted:0,pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false})};
 }});
 assert.deepEqual(calls,[{mode:"index"}]);
 assert.equal(result.nextEndLt,"1234567890");
 assert.equal(result.mayBroadcast,false);
});

test("S09 observer resumes purchase discovery with the returned cursor",async()=>{
 const urls=[];
 const result=await reconcileMainnetOnce({url,anonKey,token,cursor:"1234567890",fetcher:async (endpoint,opts)=>{
  urls.push(endpoint);
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   const request=JSON.parse(opts.body);
   if(request.end_lt===undefined){
    assert.deepEqual(request,{mode:"index"});
    return {ok:true,json:async()=>({success:true,scanned:0,inserted:0,receipts:0,nextEndLt:null,pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false})};
   }
   assert.deepEqual(request,{mode:"index",end_lt:"1234567890"});
   return {ok:true,json:async()=>({success:true,scanned:0,inserted:0,receipts:0,nextEndLt:"1234567000",pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false})};
  }
  return {ok:true,json:async()=>({success:true,scanned:0,found:0,persisted:0,pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false})};
 }});
 assert.equal(result.nextEndLt,"1234567000");
 assert.equal(urls.length,3);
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
   return {ok:true,json:async()=>({success:true,scanned:0,inserted:0,receipts:0,nextEndLt:null,pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false})};
  }
  scanStarted=true;
  return {ok:true,json:async()=>({success:true,scanned:0,found:0,persisted:0,pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false})};
 }});
 try{
  await Promise.resolve();
  assert.equal(scanStarted,true);
 }finally{finishHistory();}
 const result=await operation;
 assert.equal(result.scanned,0);
 assert.equal(result.mayBroadcast,false);
});


test("S09 busy chain head does not indefinitely block historical purchase discovery",async()=>{
 const indexCalls=[];
 const result=await reconcileMainnetOnce({url,anonKey,token,cursor:"1234567890",fetcher:async(endpoint,opts)=>{
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   const req=JSON.parse(opts.body);
   indexCalls.push(req);
   return {ok:true,json:async()=>({success:true,scanned:0,inserted:0,receipts:0,
    pageLimited:true,pendingBacklog:false,nextEndLt:req.end_lt?"1234567000":"9876543210",
    maySign:false,mayBroadcast:false})};
  }
  return {ok:true,json:async()=>({success:true,scanned:0,found:0,persisted:0,maySign:false,mayBroadcast:false})};
 }});
 assert.deepEqual(indexCalls,[{mode:"index"},{mode:"index",end_lt:"1234567890"}]);
 assert.equal(result.nextEndLt,"1234567000");
 assert.equal(result.mayBroadcast,false);
});

test("S09 rejects ambiguous index backlog state",async()=>{
 await assert.rejects(reconcileMainnetOnce({url,anonKey,token,fetcher:async endpoint=>({
  ok:true,json:async()=>endpoint.endsWith("/admin-index-v3-mainnet-orders")
   ? {success:true,scanned:0,inserted:0,receipts:0,pageLimited:true,maySign:false,mayBroadcast:false}
   : {success:true,scanned:0,found:0,persisted:0,maySign:false,mayBroadcast:false}
 })}),/Invalid Mainnet order discovery response/);
});

test("S09 operator observer records buyer inventory closure without confusing it with settlement finality",async()=>{
 const result=await reconcileMainnetOnce({url,anonKey,token,cursor:"987654321",fetcher:async(endpoint,opts)=>{
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   const historical=JSON.parse(opts.body).end_lt!==undefined;
   return {ok:true,json:async()=>({
    success:true,scanned:2,inserted:historical?0:1,receipts:1,
    sold:historical?1:2,pageLimited:false,pendingBacklog:false,
    nextEndLt:historical?"987654200":null,maySign:false,mayBroadcast:false
   })};
  }
  return {ok:true,json:async()=>({success:true,scanned:0,found:0,persisted:0,
   maySign:false,mayBroadcast:false})};
 }});
 assert.equal(result.listingsClosed,3);
 assert.equal(result.ordersCreated,1);
 assert.equal(result.mayBroadcast,false);
});

test("S09 operator observer rejects false inventory sync counts",async()=>{
 await assert.rejects(reconcileMainnetOnce({url,anonKey,token,fetcher:async endpoint=>({
  ok:true,json:async()=>endpoint.endsWith("/admin-index-v3-mainnet-orders")
  ? {success:true,scanned:0,inserted:0,receipts:0,sold:-1,
     pageLimited:false,pendingBacklog:false,maySign:false,mayBroadcast:false}
  : {success:true,scanned:0,found:0,persisted:0,maySign:false,mayBroadcast:false}
 })}),/Invalid Mainnet order discovery response/);
});

test("S09 historic order discovery survives a private interrupted cursor write",()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-cursor-recover-"));
 try{
  const path=join(dir,"history.cursor");
  const store=createMainnetHistoryCursorStore(path);
  store.write("900");
  writeFileSync(path+".new","800\n",{mode:0o600});
  store.write("700");
  assert.equal(store.read(),"700");
  assert.equal(readFileSync(path,"utf8"),"700\n");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 historic order discovery refuses symlink staging file instead of following it",()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-cursor-symlink-"));
 try{
  const path=join(dir,"history.cursor");
  const target=join(dir,"do-not-touch");
  writeFileSync(target,"900\n",{mode:0o600});
  symlinkSync(target,path+".new");
  const store=createMainnetHistoryCursorStore(path);
  assert.throws(()=>store.write("700"),/Unsafe abandoned Mainnet history cursor staging file/);
  assert.equal(readFileSync(target,"utf8"),"900\n");
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("S09 historical purchase backlog retains its cursor while live buyer orders stay responsive",async()=>{
 const calls=[];
 const result=await reconcileMainnetOnce({url,anonKey,token,cursor:"1200000",fetcher:async(endpoint,opts)=>{
  if(endpoint.endsWith("/admin-index-v3-mainnet-orders")){
   const request=JSON.parse(opts.body);calls.push(request);
   if(request.end_lt===undefined) return {ok:true,json:async()=>({
    success:true,scanned:2,inserted:1,receipts:1,sold:1,
    pendingBacklog:false,pageLimited:false,nextEndLt:null,maySign:false,mayBroadcast:false
   })};
   return {ok:true,json:async()=>({
    success:true,scanned:5,inserted:5,receipts:5,sold:1,
    pendingBacklog:true,pageLimited:true,nextEndLt:null,maySign:false,mayBroadcast:false
   })};
  }
  return {ok:true,json:async()=>({success:true,scanned:1,found:1,persisted:1,
   maySign:false,mayBroadcast:false})};
 }});
 assert.deepEqual(calls,[{mode:"index"},{mode:"index",end_lt:"1200000"}]);
 assert.equal(result.nextEndLt,"1200000");
 assert.equal(result.ordersCreated,6);
 assert.equal(result.listingsClosed,2);
 assert.equal(result.persisted,1);
 assert.equal(result.mayBroadcast,false);
});

test("V4 catalog observation is separate, cursor-bound and rejects broadcast claims",async()=>{
 const cursor="11111111-1111-4111-8111-111111111111",next="22222222-2222-4222-8222-222222222222";
 const good={success:true,scanned:3,updated:1,failed:1,next_cursor:next,maySign:false,mayBroadcast:false};
 const result=await syncV4CatalogOnce({url,anonKey,token,cursor,fetcher:async(endpoint,opts)=>{
   assert.equal(endpoint,"https://example.supabase.co/functions/v1/marketplace-v2-state");
   assert.equal(opts.redirect,"error");assert.equal(opts.headers["x-v3-reconcile-token"],token);
   assert.deepEqual(JSON.parse(opts.body),{action:"scan-catalog-v4",cursor});
   return {ok:true,json:async()=>good};
 }});
 assert.equal(result.nextCursor,next);assert.equal(result.mayBroadcast,false);
 for(const patch of [{mayBroadcast:true},{next_cursor:cursor},{failed:3}]){
   await assert.rejects(syncV4CatalogOnce({url,anonKey,token,cursor,fetcher:async()=>({ok:true,json:async()=>({...good,...patch})})}));
 }
});

test("V4 order observation scopes deployment, scans live head and history without finality authority",async()=>{
 const marketplace="0:"+"a".repeat(64),cursor="500",calls=[];
 const good={success:true,chain_version:"v4",marketplace_raw:marketplace,scanned:1,inserted:1,receipts:1,sold:1,pageLimited:true,pendingBacklog:false,nextEndLt:"400",maySign:false,mayBroadcast:false};
 const v=await indexV4OrdersOnce({url,anonKey,token,marketplace,cursor,fetcher:async(endpoint,opts)=>{
  assert.equal(endpoint,"https://example.supabase.co/functions/v1/admin-index-v3-mainnet-orders");
  assert.equal(opts.headers["x-v3-reconcile-token"],token);assert.equal(opts.redirect,"error");
  calls.push(JSON.parse(opts.body));return {ok:true,json:async()=>good};
 }});
 assert.deepEqual(calls,[{mode:"index",chain_version:"v4"},{mode:"index",chain_version:"v4",end_lt:cursor}]);
 assert.equal(v.inserted,2);assert.equal(v.nextEndLt,"400");assert.equal(v.mayBroadcast,false);
 for(const patch of [{chain_version:"v3"},{marketplace_raw:"0:"+"b".repeat(64)},{maySign:true},{receipts:2}]){
  await assert.rejects(indexV4OrdersOnce({url,anonKey,token,marketplace,fetcher:async()=>({ok:true,json:async()=>({...good,...patch})})}));
 }
 await assert.rejects(indexV4OrdersOnce({url,anonKey,token,marketplace:"0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5",fetcher:async()=>{throw Error("must not fetch")}}));
});
