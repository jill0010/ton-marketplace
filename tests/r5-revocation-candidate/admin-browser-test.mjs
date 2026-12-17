import {createServer} from "node:http";
import {readFileSync,mkdtempSync,existsSync} from "node:fs";
import {rm} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawn,spawnSync} from "node:child_process";
import assert from "node:assert/strict";
const chrome=process.argv[2];
assert.ok(chrome&&chrome.startsWith("/"));
assert.ok(typeof process.getuid==="function"&&process.getuid()!==0,"Browser must run unprivileged");
assert.equal(process.env.CI,"true");
assert.ok(Object.keys(process.env).every(k=>["PATH","HOME","CI"].includes(k)),"Browser harness environment not scrubbed");
const version=spawnSync(chrome,["--version"],{encoding:"utf8",timeout:10000});
if(version.error)throw version.error;
assert.equal(version.status,0,version.stderr||"Browser version command failed");console.log(version.stdout.trim());
const profile=mkdtempSync(join(tmpdir(),"r5-browser-"));
const html=readFileSync(new URL("./admin-browser-fixture.html",import.meta.url));
const mod=readFileSync(new URL("../../src/lib/admin-auth-coordination.mjs",import.meta.url));
let resolveResult,rejectResult;
const result=new Promise((resolve,reject)=>{resolveResult=resolve;rejectResult=reject});
const server=createServer((req,res)=>{
 if(req.method==="GET"&&(req.url==="/"||req.url==="/frame")){res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});res.end(html);return}
 if(req.method==="GET"&&req.url==="/coord.mjs"){res.writeHead(200,{"content-type":"text/javascript","cache-control":"no-store"});res.end(mod);return}
 if(req.method==="POST"&&req.url==="/result"){
  let body="";req.on("data",c=>{body+=c;if(body.length>8192)req.destroy()});
  req.on("end",()=>{try{const v=JSON.parse(body);res.end("ok");resolveResult(v)}catch(e){rejectResult(e)}});return
 }
 res.writeHead(404);res.end();
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve)});
const child=spawn(chrome,["--headless","--disable-background-networking","--disable-component-update","--no-first-run","--no-default-browser-check","--user-data-dir="+profile,"http://127.0.0.1:"+server.address().port+"/"],{detached:true,stdio:["ignore","ignore","inherit"]});
child.once("error",rejectResult);child.once("exit",code=>rejectResult(Error("Browser exited "+code)));
const timer=setTimeout(()=>rejectResult(Error("Browser fixture timeout")),45000);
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
 const v=await result;console.log(JSON.stringify(v));assert.equal(v.ok,true);assert.deepEqual(v.results,["remote invalidation delivered","overlapping mutation rejected","lock released after completion","lock released after failure"]);
}catch(e){failed=true;original=e}
clearTimeout(timer);
try{await cleanup()}catch(e){if(failed)throw new AggregateError([original,e],"Browser assertions and cleanup failed",{cause:original});throw e}
if(failed)throw original;
console.log("PASS all four browser assertions and mandatory cleanup");
