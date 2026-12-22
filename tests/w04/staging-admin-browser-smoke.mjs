// Called by the existing CI browser runner in its fresh, loopback-only netns.
// CDP intercepts every page request and fulfills synthetic HTTPS documents and
// one deliberately rejected fake Auth request. No DNS, real Auth or wallets.
import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,readdirSync,existsSync} from "node:fs";
import {rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
const chrome=process.argv[2];
assert.ok(chrome?.startsWith("/")&&process.getuid()!==0);
assert.equal(process.env.CI,"true");
assert.ok(Object.keys(process.env).every(k=>["PATH","HOME","CI"].includes(k)));
const root=resolve(import.meta.dirname,"../.."),dir=mkdtempSync(join(tmpdir(),"w04-staging-browser-"));
const origin="https://admin.fixture.invalid",other="https://wrong.fixture.invalid",ref="a".repeat(20),target=`https://${ref}.supabase.co`;
function fixture(flag){
 const out=join(dir,flag);
 const run=spawnSync(process.execPath,[join(root,"node_modules/vite/bin/vite.js"),"build","--config","vite.w04-staging.config.mjs","--outDir",out],{cwd:root,env:{...process.env,VITE_W04_OFFICIAL_UPLOAD_ENABLED:flag,VITE_W04_TARGET_PROJECT_REF:ref,VITE_SUPABASE_URL:target,VITE_W04_ADMIN_ORIGIN:origin,VITE_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_synthetic_fixture"},encoding:"utf8",timeout:120000});
 assert.equal(run.status,0,run.error?.message??run.stderr);
 const assets=new Set(readdirSync(join(out,"assets")).map(x=>"/assets/"+x));
 const csp=readFileSync(join(out,"_headers"),"utf8").split("\n").find(l=>l.includes("Content-Security-Policy: ")).split(": ")[1];
 return {out,assets,csp};
}
let child,group,buffer="",seq=0,exitError;
const pending=new Map(),scenarios=new Map();
function cdp(method,params={},sessionId){
 return new Promise((res,rej)=>{
  if(exitError){rej(exitError);return;}
  const id=++seq,timer=setTimeout(()=>{pending.delete(id);rej(Error("CDP timeout "+method));},12000);
  pending.set(id,{res,rej,timer});child.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+"\0");
 });
}
function response(session,p,status,body,headers){
 return cdp("Fetch.fulfillRequest",{requestId:p.requestId,responseCode:status,responseHeaders:Object.entries(headers).map(([name,value])=>({name,value})),body:Buffer.from(body).toString("base64")},session);
}
async function intercept(session,p){
 const s=scenarios.get(session);
 assert.ok(s,"Unknown request session");
 const u=new URL(p.request.url);
 if(u.origin===s.site&&p.request.method==="GET"){
  let file,type;
  if(s.build.assets.has(u.pathname)){file=join(s.build.out,u.pathname.slice(1));type=u.pathname.endsWith(".js")?"text/javascript":"text/css";}
  else if(u.pathname==="/favicon.ico")return response(session,p,404,"",{"content-type":"text/plain"});
  else if(u.pathname===s.path.split(/[?#]/)[0]){file=join(s.build.out,"index.html");type="text/html; charset=utf-8";}
  if(file)return response(session,p,200,readFileSync(file),{"content-type":type,"content-security-policy":s.build.csp,"x-content-type-options":"nosniff","cache-control":"no-store"});
 }
 if(s.login&&u.origin===target&&u.pathname==="/auth/v1/token"&&u.search==="?grant_type=password"&&["POST","OPTIONS"].includes(p.request.method)){
  s.calls.push(p.request.method);
  return response(session,p,p.request.method==="OPTIONS"?204:400,p.request.method==="OPTIONS"?"":'{"code":"invalid_credentials","msg":"synthetic rejection"}',{
   "content-type":"application/json","access-control-allow-origin":s.site,"access-control-allow-methods":"POST, OPTIONS",
   "access-control-allow-headers":"authorization,apikey,content-type,x-client-info,x-supabase-api-version"
  });
 }
 s.unexpected.push(p.request.method+" "+u.origin+u.pathname);
 await cdp("Fetch.failRequest",{requestId:p.requestId,errorReason:"BlockedByClient"},session);
}
function packet(msg){
 if(msg.id){
  const p=pending.get(msg.id);if(!p)return;pending.delete(msg.id);clearTimeout(p.timer);
  if(msg.error)p.rej(Error("CDP command rejected "+msg.error.message));else p.res(msg.result);return;
 }
 if(msg.method==="Fetch.requestPaused"){
  void intercept(msg.sessionId,msg.params).catch(e=>{const s=scenarios.get(msg.sessionId);if(s)s.failure=e;});
 }else if(msg.method==="Runtime.exceptionThrown"){
  const s=scenarios.get(msg.sessionId);if(s)s.errors.push(msg.params.exceptionDetails?.text??"runtime exception");
 }
}
async function evaluate(session,expression){
 const v=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true},session);
 if(v.exceptionDetails)throw Error("Browser fixture evaluate failed: "+(v.exceptionDetails.exception?.className??v.exceptionDetails.text));
 return v.result?.value;
}
async function until(session,expression){
 for(let i=0;i<100;i++){
  const s=scenarios.get(session);if(s.failure)throw s.failure;
  if(await evaluate(session,expression))return;await delay(100);
 }
 throw Error("Browser fixture assertion timed out");
}
async function smoke(build,site,path,active=false){
 const {browserContextId}=await cdp("Target.createBrowserContext",{disposeOnDetach:true});
 const {targetId}=await cdp("Target.createTarget",{url:"about:blank",browserContextId});
 const {sessionId}=await cdp("Target.attachToTarget",{targetId,flatten:true});
 const s={build,site,path,login:false,calls:[],unexpected:[],errors:[]};scenarios.set(sessionId,s);
 console.log("W04 synthetic browser route",active?"active":"hold",site,path);
 try{
  await cdp("Runtime.enable",{},sessionId);
  await cdp("Fetch.enable",{patterns:[{urlPattern:"*",requestStage:"Request"}]},sessionId);
  await cdp("Page.navigate",{url:site+path},sessionId);
  if(active){
   await until(sessionId,`location.href===${JSON.stringify(site+path)}&&document.querySelector('input[type=email]')!==null&&document.body?.innerText.includes('官方商品管理 · Staging')`);
   assert.deepEqual(s.calls,[]);assert.deepEqual(s.unexpected,[]);
   // Synthetic rejected login only; do not create a session, enroll or mutate.
   s.login=true;
   await evaluate(sessionId,`(()=>{for(const [type,value] of [['email','synthetic@example.invalid'],['password','synthetic-not-a-password']]){const i=document.querySelector('input[type='+type+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,value);i.dispatchEvent(new Event('input',{bubbles:true}));}return true})()`);
   await delay(100);
   await evaluate(sessionId,"document.querySelector('form button').click();true");
   await until(sessionId,"document.body?.innerText.includes('登录未确认，请核对专属 Staging 账号。')");
   assert.equal(s.calls.filter(x=>x==="POST").length,1);
  }else{
   await until(sessionId,`location.href===${JSON.stringify(site+path)}&&document.body?.innerText.includes('W04 HOLD — 官方商品管理尚未授权此环境。')`);
   assert.equal(await evaluate(sessionId,"document.querySelector('input[type=email]')===null"),true);
   assert.deepEqual(s.calls,[]);
  }
  await delay(100);if(s.failure)throw s.failure;
  assert.deepEqual(s.unexpected,[]);assert.deepEqual(s.errors,[]);
 }finally{
  await cdp("Target.disposeBrowserContext",{browserContextId});scenarios.delete(sessionId);
 }
}
async function stop(){
 if(!group)return;
 const members=()=>{const p=spawnSync("ps",["-eo","pgid=,stat="],{encoding:"utf8",timeout:5000});assert.equal(p.status,0);return p.stdout.trim().split("\n").some(l=>{const [id,state]=l.trim().split(/\s+/);return Number(id)===group&&!state.startsWith("Z")})};
 const signal=s=>{try{process.kill(-group,s)}catch(e){if(e.code!=="ESRCH")throw e}};
 signal("SIGTERM");
 for(let i=0;i<50&&members();i++)await delay(100);
 if(members()){signal("SIGKILL");for(let i=0;i<50&&members();i++)await delay(100);}
 assert.ok(!members(),"Owned browser process group not stopped");
}
try{
 const off=fixture("false"),on=fixture("true");
 const version=spawnSync(chrome,["--version"],{encoding:"utf8",timeout:10000});assert.equal(version.status,0);console.log(version.stdout.trim());
 child=spawn(chrome,["--headless","--disable-background-networking","--disable-component-update","--no-first-run","--no-default-browser-check","--user-data-dir="+join(dir,"profile"),"--remote-debugging-pipe","about:blank"],{detached:true,stdio:["ignore","ignore","inherit","pipe","pipe"]});
 group=child.pid;assert.ok(Number.isSafeInteger(group)&&group>1&&group!==process.pid);
 const fail=e=>{exitError=e;for(const [id,p] of pending){clearTimeout(p.timer);p.rej(e);pending.delete(id)}};
 child.once("error",fail);child.once("exit",code=>fail(Error("Browser exited "+code)));
 child.stdio[3].on("error",fail);child.stdio[4].on("error",fail);child.stdio[4].setEncoding("utf8");
 child.stdio[4].on("data",chunk=>{buffer+=chunk;if(buffer.length>2_000_000){fail(Error("CDP message too large"));return}let end;while((end=buffer.indexOf("\0"))>=0){const raw=buffer.slice(0,end);buffer=buffer.slice(end+1);try{packet(JSON.parse(raw))}catch(e){fail(e)}}});
 for(const path of ["/admin/products","/admin/tasks","/","/mini-app.html"])await smoke(off,origin,path);
 console.log("PASS W04 browser OFF: four paths HOLD, no nonlocal request");
 for(const [site,path] of [[other,"/admin/products"],[origin,"/admin/tasks"],[origin,"/admin/products?code=synthetic"],[origin,"/admin/products#synthetic"],[origin,"/mini-app.html"]])await smoke(on,site,path);
 console.log("PASS W04 browser ON: wrong origin/old page/query/hash/Mini App HOLD, no nonlocal request");
 await smoke(on,origin,"/admin/products",true);
 console.log("PASS W04 browser ON exact route: isolated login, one synthetic rejected Auth request, no other request");
}finally{
 try{await stop()}finally{await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200});assert.ok(!existsSync(dir))}
}
