import {createServer} from "node:http";
import {readFileSync,mkdtempSync,existsSync} from "node:fs";
import {rm} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {spawn,spawnSync} from "node:child_process";
import assert from "node:assert/strict";
const chrome=process.argv[2],mode=process.argv[3]??"iframe";
assert.ok(["iframe","tabs","sdk","auction"].includes(mode),"Invalid browser fixture mode");
assert.ok(chrome&&chrome.startsWith("/"));
assert.ok(typeof process.getuid==="function"&&process.getuid()!==0,"Browser must run unprivileged");
assert.equal(process.env.CI,"true");
assert.ok(Object.keys(process.env).every(k=>["PATH","HOME","CI"].includes(k)),"Browser harness environment not scrubbed");
const version=spawnSync(chrome,["--version"],{encoding:"utf8",timeout:10000});
if(version.error)throw version.error;
assert.equal(version.status,0,version.stderr||"Browser version command failed");console.log(version.stdout.trim());
let sdkBundle;
if(mode==="sdk"||mode==="auction"){
 const {build}=await import("vite");
 const ports=fileURLToPath(new URL("./auction-page-fixture-ports.mjs",import.meta.url));
 const plugins=mode==="auction"?[(await import("@vitejs/plugin-react")).default(),{name:"isolated-auction-fixture-ports",enforce:"pre",resolveId(source,importer){
  if(importer?.includes("/src/")&&(/^(?:\.\.\/|\.\/)(?:lib\/)?(?:supabase|telegram-login|useLanguage)(?:\.ts)?$/.test(source)||source==="@tonconnect/ui-react"||source==="../hooks/useVerifiedTonWallet"))return ports;
 }}]:[];
 const entry=fileURLToPath(new URL(mode==="auction"?"./auction-page-browser-fixture.jsx":"./auth-browser-sdk-fixture.mjs",import.meta.url));
 // React's browser application normally receives the production NODE_ENV
 // substitution. Vite library mode does not supply that guarantee.
 // Use the application build for real pages; retain original SDK build.
 const built=mode==="auction"?await build({configFile:false,envDir:false,mode:"production",logLevel:"warn",plugins,define:{"process.env.NODE_ENV":JSON.stringify("production")},build:{write:false,minify:false,modulePreload:false,rollupOptions:{input:entry,output:{inlineDynamicImports:true,entryFileNames:"fixture.mjs"}}}}):await build({configFile:false,envFile:false,logLevel:"warn",plugins,build:{write:false,minify:false,lib:{entry,formats:["es"],fileName:"fixture"},rollupOptions:{output:{inlineDynamicImports:true}}}});

 const outputs=(Array.isArray(built)?built:[built]).flatMap(x=>x.output??[]);
 const chunks=outputs.filter(x=>x.type==="chunk");
 assert.equal(chunks.length,1,"Expected single offline SDK bundle");
 sdkBundle=chunks[0].code;
 if(mode==="auction"){assert.equal(chunks[0].imports.length,0,"Unexpected external browser imports");assert.equal(chunks[0].dynamicImports.length,0,"Unexpected dynamic browser imports");assert.ok(!/\bprocess\.env\.NODE_ENV\b/.test(sdkBundle),"Unresolved React browser NODE_ENV");}
 console.log(mode==="auction"?"PASS actual auction page fixture bundled without network":"PASS locked browser SDK fixture bundled without network");
}
const profile=mkdtempSync(fileURLToPath(new URL("r5-browser-", "file://"+tmpdir()+"/")));
const html=readFileSync(new URL("./admin-browser-fixture.html",import.meta.url));
const tabs=readFileSync(new URL("./admin-browser-tabs.html",import.meta.url));
const releaseCheck=readFileSync(new URL("./browser-release-check.mjs",import.meta.url));
const auctionBootstrap=readFileSync(new URL("./auction-browser-bootstrap.mjs",import.meta.url));
const mod=readFileSync(new URL("../../src/lib/admin-auth-coordination.mjs",import.meta.url));
let resolveResult,rejectResult;
const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject});
const server=createServer((req,res)=>{
 if(req.method==="GET"&&(req.url==="/"||req.url==="/frame")){res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});res.end(html);return}
 if(req.method==="GET"&&(req.url==="/tabs"||req.url==="/tab-worker")){res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});res.end(tabs);return}
 if((mode==="sdk"||mode==="auction")&&req.method==="GET"&&(mode==="auction"?req.url==="/auction":req.url==="/sdk"||req.url==="/sdk-worker")){res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'none'; script-src 'self'; connect-src 'self'"});res.end(mode==="auction"?'<!doctype html><html><head><meta charset="utf-8"><title>Auction fixture</title></head><body><script type="module" src="/auction-bootstrap.mjs"></script></body></html>':'<!doctype html><meta charset="utf-8"><title>SDK fixture</title><script type="module" src="/sdk-bundle.mjs"></script>');return}
 if(mode==="auction"&&req.method==="GET"&&req.url==="/auction-bootstrap.mjs"){res.writeHead(200,{"content-type":"text/javascript","cache-control":"no-store"});res.end(auctionBootstrap);return}
 if((mode==="sdk"||mode==="auction")&&req.method==="GET"&&req.url==="/sdk-bundle.mjs"){res.writeHead(200,{"content-type":"text/javascript","cache-control":"no-store"});res.end(sdkBundle);return}
 if(req.method==="GET"&&req.url==="/release-check.mjs"){res.writeHead(200,{"content-type":"text/javascript","cache-control":"no-store"});res.end(releaseCheck);return}
 if(req.method==="GET"&&req.url==="/coord.mjs"){res.writeHead(200,{"content-type":"text/javascript","cache-control":"no-store"});res.end(mod);return}
 if(req.method==="POST"&&req.url==="/result"){
  let body="";req.on("data",c=>{body+=c;if(body.length>8192)req.destroy()});
  req.on("end",()=>{try{const v=JSON.parse(body);res.end("ok");resolveResult(v)}catch(e){rejectResult(e)}});return
 }
 res.writeHead(404);res.end();
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve)});
const origin="http://127.0.0.1:"+server.address().port;
const child=spawn(chrome,["--headless","--disable-background-networking","--disable-component-update","--no-first-run","--no-default-browser-check","--user-data-dir="+profile,...(mode!=="iframe"?["--remote-debugging-pipe"]:[]),origin+(mode==="auction"?"/auction":mode==="sdk"?"/sdk":mode==="tabs"?"/tabs":"/")],{detached:true,stdio:mode!=="iframe"?["ignore","ignore","inherit","pipe","pipe"]:["ignore","ignore","inherit"]});
child.once("error",rejectResult);child.once("exit",code=>rejectResult(Error("Browser exited "+code)));
const timer=setTimeout(()=>rejectResult(Error("Browser fixture timeout")),45000);
// Chrome DevTools pipe is inherited locally, no listening debug TCP port.
const cdpPending=new Map();let cdpId=0,cdpBuffer="";
if(mode!=="iframe"){
 child.stdio[3].on("error",rejectResult);
 child.stdio[4].on("error",rejectResult);
 child.stdio[4].setEncoding("utf8");
 child.stdio[4].on("data",chunk=>{
  cdpBuffer+=chunk;
  if(cdpBuffer.length>2_000_000){rejectResult(Error("CDP response too large"));return}
  let end;
  while((end=cdpBuffer.indexOf("\0"))>=0){
   const raw=cdpBuffer.slice(0,end);cdpBuffer=cdpBuffer.slice(end+1);
   try{const msg=JSON.parse(raw);const pending=cdpPending.get(msg.id);if(pending){cdpPending.delete(msg.id);if(msg.error)pending.reject(Error("CDP target creation failed"));else pending.resolve(msg.result)}}catch(e){rejectResult(e)}
  }
 });
}
function cdp(method,params={}){
 return new Promise((resolve,reject)=>{
  const id=++cdpId;cdpPending.set(id,{resolve,reject});
  child.stdio[3].write(JSON.stringify({id,method,params})+"\0");
 });
}
async function createWorkerTab(){
 const target=await cdp("Target.createTarget",{url:origin+(mode==="sdk"?"/sdk-worker":"/tab-worker")});
 assert.ok(typeof target.targetId==="string"&&target.targetId);
 const {targetInfos}=await cdp("Target.getTargets");
 assert.ok(targetInfos.some(t=>t.type==="page"&&t.targetId===target.targetId),"Worker is not a top-level page");
 console.log("PASS independent Chrome page target created via pipe");
}
// Only the independently spawned browser's process group is signalled.
// Zombie members cannot write to the disposable profile.
const group=child.pid;
function activeMembers(){
 if(!group)return [];
 assert.ok(Number.isSafeInteger(group)&&group>1&&group!==process.pid,"Invalid browser group");
 const ps=spawnSync("ps",["-eo","pid=,pgid=,stat="],{encoding:"utf8",timeout:5000});
 if(ps.error)throw ps.error;
 assert.equal(ps.status,0,"Process inventory failed");
 return ps.stdout.trim().split("\n").map(line=>line.trim().split(/\s+/)).filter(([,pgid,stat])=>Number(pgid)===group&&!stat.startsWith("Z"));
}
function signalGroup(signal){
 if(!group)return;
 try{process.kill(-group,signal)}catch(e){if(e.code!=="ESRCH")throw e}
}
async function waitGroup(ms){
 const end=performance.now()+ms;
 while(activeMembers().length){
  if(performance.now()>=end)return false;
  await delay(100);
 }
 return true;
}
async function cleanup(){
 const errors=[];
 try{
  signalGroup("SIGTERM");
  if(!await waitGroup(8000)){
   console.log("Browser group still active; terminating owned group");
   signalGroup("SIGKILL");
   assert.ok(await waitGroup(5000),"Browser process group did not terminate");
  }
  console.log("PASS browser process group stopped");
 }catch(e){errors.push(e)}
 try{
  server.closeAllConnections();
  await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));
 }catch(e){errors.push(e)}
 try{
  // Chrome helpers can finish filesystem writes shortly after the leader exits.
  // Retry transient ENOTEMPTY/EBUSY errors, but never suppress final failure.
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});
  assert.ok(!existsSync(profile),"Disposable browser profile still exists");
  console.log("PASS disposable browser profile removed");
 }catch(e){errors.push(e)}
 if(errors.length)throw new AggregateError(errors,"Browser fixture cleanup failed");
}
let failed=false,original;
try{
 if(mode==="sdk"||mode==="tabs")await Promise.race([createWorkerTab(),result.then(()=>{throw Error("Fixture returned before independent target creation")})]);
 const v=await result;console.log(JSON.stringify(v));assert.equal(v.ok,true);
 assert.deepEqual(v.results,mode==="auction"?["actual draft submit and exact cancellation","actual watchlist uses refreshed same-session bearer","actual quote remains nonpayable","old detail sealed after native replacement","logout seals delayed mutation and duplicate click","actual history wallet change and logout isolation","actual page expiry seals actions","actual unmount discards pending result"]:mode==="iframe"?["remote invalidation delivered","overlapping mutation rejected","lock released after completion","lock released after failure"]:mode==="tabs"?["independent top-level contexts","remote invalidation sealed old authorization","overlapping mutation rejected","late synthetic Auth result rejected","lock released after completion","lock released after failure"]:["real browser SDK in two top-level pages","remote SDK sign-in and verified local scope","SDK session replacement rejects old authority","delayed actual SDK refresh remains sealed","actual browser SDK automatic refresh remains sealed","SDK cross-page logout and storage cleanup"]);
}catch(e){failed=true;original=e}
clearTimeout(timer);
try{await cleanup()}catch(e){if(failed)throw new AggregateError([original,e],"Browser assertions and cleanup failed",{cause:original});throw e}
if(failed)throw original;
console.log(mode==="auction"?"PASS all eight actual auction page browser assertions and mandatory cleanup":mode==="iframe"?"PASS all four browser assertions and mandatory cleanup":mode==="tabs"?"PASS all six independent-page assertions and mandatory cleanup":"PASS all six browser SDK assertions and mandatory cleanup");
