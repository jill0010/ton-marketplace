import {createServer} from "node:http";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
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
const child=spawn(chrome,["--headless","--disable-background-networking","--disable-component-update","--no-first-run","--no-default-browser-check","--user-data-dir="+profile,"http://127.0.0.1:"+server.address().port+"/"],{stdio:["ignore","ignore","inherit"]});
child.once("error",rejectResult);child.once("exit",code=>rejectResult(Error("Browser exited "+code)));
const timer=setTimeout(()=>rejectResult(Error("Browser fixture timeout")),45000);
try{const v=await result;console.log(JSON.stringify(v));assert.equal(v.ok,true);assert.deepEqual(v.results,["remote invalidation delivered","overlapping mutation rejected","lock released after completion","lock released after failure"])}
finally{clearTimeout(timer);child.kill("SIGTERM");server.closeAllConnections();await new Promise(r=>server.close(r));await new Promise(r=>{if(child.exitCode!==null||child.signalCode!==null)r();else child.once("exit",r)});rmSync(profile,{recursive:true,force:true})}
