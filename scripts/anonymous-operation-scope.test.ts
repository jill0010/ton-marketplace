import {runBoundAnonymous,runBoundTelegramPage,telegramPageKey,createTelegramChildFence,createObservedTelegramAuthority} from "../src/lib/anonymous-operation-scope.ts";
import {matchesObservedIdentity} from "../supabase/functions/v4-telegram-login/observed-identity.ts";
const at=1700000000000,actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
const session=(id=sid,expires=at/1000+60,anon=true,aal="aal1")=>({user:{id:actor,is_anonymous:anon},access_token:"x."+btoa(JSON.stringify({sub:actor,session_id:id,exp:expires,aal})).replaceAll("=","")+".x"});
const check=(v:unknown,m:string)=>{if(!v)throw Error(m)};
async function denied(fn:()=>Promise<unknown>){let failure=false;try{await fn()}catch{failure=true}check(failure,"unexpected result")}
Deno.test("Scoped anonymous operation refuses replacement before dispatch",async()=>{
 let writes=0;await denied(()=>runBoundAnonymous(session(),async()=>session(other),()=>true,()=>at,async()=>{writes++;return true}));check(writes===0,"replacement dispatched");
});
Deno.test("Scoped anonymous operation uses exact checked same-session refreshed bearer",async()=>{
 const before=session(),fresh=session(sid,at/1000+180);let sent="";
 const result=await runBoundAnonymous(before,async()=>fresh,()=>true,()=>at,async token=>{sent=token;return "synthetic"});
 check(result==="synthetic"&&sent===fresh.access_token&&sent!==before.access_token,"wrong bearer");
});
Deno.test("Scoped anonymous operation rejects delayed response after replacement or local cancellation",async()=>{
 for(const changed of ["session","generation"]){
  let latest=session(),live=true,release!:(v:string)=>void,started!:()=>void;
  const ready=new Promise<void>(r=>started=r);
  const work=runBoundAnonymous(latest,async()=>latest,()=>live,()=>at,()=>{started();return new Promise<string>(r=>release=r)});
  await ready;if(changed==="session")latest=session(other);else live=false;release("old");await denied(()=>work);
 }
});
Deno.test("Scoped anonymous operation refuses expired, formal and changed AAL sessions",async()=>{
 for(const invalid of [session(sid,at/1000),session(sid,at/1000+60,false),session(sid,at/1000+60,true,"aal2")]){
  let writes=0;await denied(()=>runBoundAnonymous(session(),async()=>invalid,()=>true,()=>at,async()=>{writes++}));check(writes===0,"invalid session dispatched");
 }
});

const telegram=(id="123",expiry=at+60_000,revision="2023-11-14T22:13:19.123456+00:00")=>({telegram_id:id,verified_at:revision,expires_at:new Date(expiry).toISOString()});
const page=(native=session(),identity=telegram())=>({native,key:telegramPageKey(native,identity,at)??""});
Deno.test("Telegram page scope binds actor, native session, AAL, verified identity and expiry",()=>{
 const original=page().key;check(original,"missing original");
 check(page(session(sid,at/1000+180)).key===original,"same-session refresh changed key");
 for(const p of [page(session(other)),page(session(sid,at/1000+60,true,"aal2")),page(session(),telegram("456")),page(session(),telegram("123",at)),page(session(sid,at/1000+60,false))])check(p.key!==original,"invalid authority reused");
});
Deno.test("Telegram page denies old snapshot before dispatch on native or Telegram replacement",async()=>{
 for(const replacement of [page(session(other)),page(session(),telegram("456"))]){
  let sent=0;await denied(()=>runBoundTelegramPage(page().key,async()=>replacement,()=>true,async()=>{sent++}));check(sent===0,"old snapshot dispatched");
 }
});
Deno.test("Telegram page rejects delayed result after native replacement, Telegram replacement or cancellation",async()=>{
 for(const changed of ["native","telegram","generation"]){
  let current=page(),live=true,release!:(v:string)=>void,started!:()=>void;
  const ready=new Promise<void>(r=>started=r);
  const work=runBoundTelegramPage(current.key,async()=>current,()=>live,()=>{started();return new Promise<string>(r=>release=r)});
  await ready;if(changed==="native")current=page(session(other));else if(changed==="telegram")current=page(session(),telegram("456"));else live=false;
  release("synthetic");await denied(()=>work);
 }
});
Deno.test("Telegram page initial read returns bound snapshot and same-session refresh retains authority",async()=>{
 const before=page(),fresh=page(session(sid,at/1000+180));let reads=0,sent:unknown;
 const result=await runBoundTelegramPage(null,async()=>++reads===1?before:fresh,()=>true,async native=>{sent=native;return "fixture"});
 check(result.scope.key===before.key&&result.value==="fixture"&&sent===before.native,"wrong snapshot bearer");
});
Deno.test("Telegram page rejects failed operation after session change instead of publishing old error",async()=>{
 let current=page();const old=new Error("synthetic business failure");let seen:unknown;
 try{await runBoundTelegramPage(current.key,async()=>current,()=>true,async()=>{current=page(session(other));throw old})}catch(e){seen=e}
 check(seen instanceof Error&&seen!==old,"old error escaped changed authority");
});

Deno.test("Telegram child fence rejects overlapping operations and releases only its own generation",()=>{
 const key=page().key,fence=createTelegramChildFence(key,k=>k===key);fence.mount();
 const a=fence.begin();check(a?.live()&&!fence.begin(),"overlap not denied");
 fence.unmount();fence.mount();const b=fence.begin();check(b?.live()&&!a?.live(),"old lifetime retained");
 a?.finish();check(!fence.begin(),"old finish released replacement");b?.finish();check(fence.begin(),"new finish did not release");
});
Deno.test("Telegram child fence stops dispatch after synchronous parent revocation during read",async()=>{
 const key=page().key;let current:string|null=key;const fence=createTelegramChildFence(key,k=>k===current);fence.mount();
 const op=fence.begin();if(!op)throw Error("missing lease");let sent=0;
 await denied(()=>runBoundTelegramPage(key,async()=>{current=null;return page()},op.live,async()=>{sent++}));check(sent===0&&!fence.begin(),"revoked child dispatched");
});
Deno.test("Telegram child fence rejects delayed response after parent invalidation or unmount",async()=>{
 for(const mode of ["parent","unmount"]){
  const key=page().key;let current:string|null=key;const fence=createTelegramChildFence(key,k=>k===current);fence.mount();
  const op=fence.begin();if(!op)throw Error("missing lease");let release!:(v:string)=>void,started!:()=>void;const ready=new Promise<void>(r=>started=r);
  const work=runBoundTelegramPage(key,async()=>page(),op.live,()=>{started();return new Promise<string>(r=>release=r)});
  await ready;if(mode==="parent")current=null;else fence.unmount();release("synthetic");await denied(()=>work);check(!op.live(),"late child live");
 }
});

Deno.test("R6.2 page scope distinguishes same Telegram ID revisions at microsecond precision",async()=>{
 const old=page(),changed=page(session(),telegram("123",at+60_000,"2023-11-14T22:13:19.123457+00:00"));
 check(old.key&&changed.key&&old.key!==changed.key,"revision collapsed");
 check(!telegramPageKey(session(),{telegram_id:"123",expires_at:new Date(at+60000).toISOString()},at),"missing revision accepted");
 let sent=0;await denied(()=>runBoundTelegramPage(old.key,async()=>changed,()=>true,async()=>{sent++}));check(sent===0,"new revision reused old snapshot");
 let current=old;
 await denied(()=>runBoundTelegramPage(old.key,async()=>current,()=>true,async()=>{current=changed;return true}));
});
Deno.test("R6.2 observed identity rejects replacement session, copied identity and mutated revision",async()=>{
 const registry=createObservedTelegramAuthority<ReturnType<typeof telegram>>(),id=telegram();
 check(registry.remember(id,session(),at),"observation missing");
 let sent=0;const send=async()=>{sent++;return true};
 await denied(async()=>registry.run(id,async()=>session(other),()=>true,()=>at,send));
 await denied(async()=>registry.run({...id},async()=>session(),()=>true,()=>at,send));
 id.verified_at="2023-11-14T22:13:19.123457+00:00";
 await denied(async()=>registry.run(id,async()=>session(),()=>true,()=>at,send));
 check(sent===0,"unbound identity dispatched");
});
Deno.test("R6.2 observed identity accepts exact fresh bearer and rejects expired or delayed replacement",async()=>{
 const registry=createObservedTelegramAuthority<ReturnType<typeof telegram>>(),id=telegram();
 check(registry.remember(id,session(),at),"observation missing");
 const fresh=session(sid,at/1000+180);let current=fresh,sent="";
 check(await registry.run(id,async()=>current,()=>true,()=>at,async token=>{sent=token;return true})&&sent===fresh.access_token,"wrong scoped bearer");
 await denied(async()=>registry.run(id,async()=>current,()=>true,()=>at+60000,async()=>{throw Error("must not dispatch")}));
 await denied(async()=>registry.run(id,async()=>current,()=>true,()=>at,async()=>{current=session(other);return true}));
});
Deno.test("R6.2 stale anonymous error is not published after replacement",async()=>{
 let current=session(),seen:unknown;const old=Error("old request failed");
 try{await runBoundAnonymous(current,async()=>current,()=>true,()=>at,async()=>{current=session(other);throw old})}catch(e){seen=e}
 check(seen instanceof Error&&seen!==old,"stale request error escaped");
});

Deno.test("R6.2 server observation admission rejects missing, different and microsecond-stale revisions",()=>{
 const i=telegram(),body={expected_telegram_id:i.telegram_id,expected_verified_at:i.verified_at};
 check(matchesObservedIdentity(body,i,at),"exact observed revision rejected");
 for(const b of [{},{...body,expected_telegram_id:"456"},{...body,expected_verified_at:"2023-11-14T22:13:19.123457+00:00"},{...body,expected_verified_at:new Date(i.verified_at).toISOString()}])check(!matchesObservedIdentity(b,i,at),"mismatched observation accepted");
 check(!matchesObservedIdentity(body,{...i,expires_at:new Date(at).toISOString()},at),"expired revision accepted");
});
Deno.test("R6.2 page dispatch receives captured identity scope rather than a replacement",async()=>{
 const identity=telegram(),before={...page(session(),identity),identity};
 let delivered:unknown;
 await runBoundTelegramPage(before.key,async()=>before,()=>true,async(_native,scope)=>{delivered=scope.identity;return true});
 check(delivered===identity,"scope not preserved");
});

import {auctionAlertBody,checkedAuctionAlertStatus} from "../src/lib/auction-alert-scope.ts";
Deno.test("R6 D auction alert request preserves exact observed revision and response boundary",()=>{
 const i=telegram(),wallet="0:"+"a".repeat(64),b=auctionAlertBody(wallet,i,at,true);
 check(b.expected_verified_at===i.verified_at&&b.expected_telegram_id===i.telegram_id&&b.enabled===true&&b.action==="alert-preference","alert observation changed");
 const r=checkedAuctionAlertStatus({success:true,transactions_enabled:false,delivery_enabled:false,wallet,telegram_verified:true,enabled:true,can_disable:true,private:"hidden"},wallet);
 check(r.enabled&&!Object.hasOwn(r,"private"),"projection not exact");
 for(const invalid of [{...r,success:true,transactions_enabled:false,delivery_enabled:true},{...r,success:true,transactions_enabled:false,wallet:"other"}]){let bad=false;try{checkedAuctionAlertStatus(invalid,wallet)}catch{bad=true}check(bad,"invalid projection accepted")}
});
Deno.test("R6 D observed auction request denies expired or replacement session before dispatch",async()=>{
 const identity=telegram(),wallet="0:"+"a".repeat(64),registry=createObservedTelegramAuthority<typeof identity>();check(registry.remember(identity,session(),at),"missing observed identity");
 const b=auctionAlertBody(wallet,identity,at,false);let sent=0;
 await denied(()=>registry.run(identity,async()=>session(other),()=>true,()=>at,async()=>{sent++;return b}));
 await denied(()=>registry.run(identity,async()=>session(),()=>false,()=>at,async()=>{sent++;return b}));
 check(sent===0,"stale alert dispatched");
});
