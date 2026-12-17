import {createR5WalletSession,r5SessionBinding,validateR5WalletLink,r5ManifestUrl,type R5WalletState} from "../src/lib/offchain-device-session.ts";
function eq(a:unknown,b:unknown){if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify({a,b}))}
function reject(fn:()=>unknown){let failed=false;try{fn()}catch{failed=true}if(!failed)throw Error("Unexpected success")}
const now=1700000000,payload="offchain-test-v1:"+"a".repeat(64),address="0:"+"b".repeat(64);
const wallet=(chain="-3",addr=address,p=payload)=>({account:{chain,address:addr,walletStateInit:"fixture",publicKey:"c".repeat(64)},connectItems:{tonProof:{proof:{payload:p,timestamp:now,signature:"fixture",domain:{value:"freegment.com",lengthBytes:13}}}}});
function setup(){
 let clock=now,current:unknown=wallet(),calls=0,stops=0,resolve:(v:boolean)=>void=()=>{};const states:R5WalletState[]=[];
 const guard=createR5WalletSession({payload,deadline:now+110,now:()=>clock,current:()=>current,verify:()=>{calls++;return new Promise<boolean>(r=>{resolve=r})},onState:s=>states.push(s),terminate:()=>{stops++}});
 return {guard,states,resolve:(v:boolean)=>resolve(v),setCurrent:(v:unknown)=>current=v,setClock:(v:number)=>clock=v,counts:()=>[calls,stops]};
}
Deno.test("R5 connection link is exact proof-only manifest request, never embedded payment",()=>{
 const request={manifestUrl:r5ManifestUrl,items:[{name:"ton_addr",network:"-3"},{name:"ton_proof",payload}]};
 const u=new URL("https://app.tonkeeper.com/ton-connect");u.searchParams.set("v","2");u.searchParams.set("id","a".repeat(64));u.searchParams.set("r",JSON.stringify(request));
 eq(validateR5WalletLink(u.href,payload),u.href);
 for(const link of [u.href.replace("app.tonkeeper.com","evil.example"),u.href+"&e=payload",u.href+"&r=x",u.href.replace("/ton-connect","/pay")])reject(()=>validateR5WalletLink(link,payload));
 reject(()=>validateR5WalletLink(u.href,"offchain-test-v1:"+"b".repeat(64)));
 u.searchParams.set("r",JSON.stringify({...request,items:[...request.items,{name:"payment"}]}));reject(()=>validateR5WalletLink(u.href,payload));
});
Deno.test("R5 stale callbacks, repeated callbacks, disconnect and fresh reconnect",async()=>{
 const a=setup(),pending=a.guard.observe(wallet());await a.guard.observe(wallet());eq(a.counts(),[1,0]);
 a.guard.close();a.resolve(true);await pending;eq(a.guard.state(),"disconnected");eq(a.counts(),[1,1]);
 const b=setup(),p=b.guard.observe(wallet());b.resolve(true);await p;eq(b.guard.state(),"testnet_connected");
 await b.guard.observe(wallet());eq(b.counts(),[1,0]);await b.guard.observe(null);eq(b.guard.state(),"disconnected");
 await b.guard.observe(wallet());eq(b.counts(),[1,1]);
 const c=setup(),q=c.guard.observe(wallet());c.resolve(true);await q;c.setClock(now+240);c.guard.tick();eq(c.guard.state(),"expired");
});
Deno.test("R5 wrong network, account replacement, expired proof and verification denial",async()=>{
 for(const w of [wallet("-239"),wallet("-3",address,"offchain-test-v1:"+"d".repeat(64)),{account:{chain:"-3",address}}]){const x=setup();await x.guard.observe(w);eq(x.guard.state(),"failed");eq(x.counts(),[0,1])}
 const a=setup(),p=a.guard.observe(wallet());a.setCurrent(wallet("-3","0:"+"e".repeat(64)));a.resolve(true);await p;eq(a.guard.state(),"failed");
 const b=setup(),q=b.guard.observe(wallet());b.setClock(now+110);b.resolve(true);await q;eq(b.guard.state(),"expired");
 const c=setup(),r=c.guard.observe(wallet());c.resolve(false);await r;eq(c.guard.state(),"failed");
 const d=setup(),t=d.guard.observe(wallet());await d.guard.observe(wallet("-3","0:"+"e".repeat(64)));d.resolve(true);await t;eq(d.guard.state(),"failed");
});
Deno.test("R5 local continuity binds actor, Supabase session and Telegram identity",()=>{
 const id="12345678-1234-1234-1234-000000000001",sid="12345678-1234-1234-1234-000000000002";
 const session=(session_id:string,sub=id)=>({user:{id},access_token:"x."+btoa(JSON.stringify({sub,session_id})).replaceAll("=","")+".x"});
 const i={telegram_id:"100"},a=r5SessionBinding(session(sid),i);eq(a!==null,true);eq(a,r5SessionBinding(session(sid),i));
 eq(a===r5SessionBinding(session(id),i),false);eq(a===r5SessionBinding(session(sid),{telegram_id:"101"}),false);eq(r5SessionBinding(session(sid,"other"),i),null);eq(r5SessionBinding(null,i),null);
});

import {sameR5SessionBinding} from "../src/lib/offchain-device-session.ts";
Deno.test("R5 recovery snapshot refuses changed session even for same actor and Telegram identity",()=>{
 const id="12345678-1234-1234-1234-000000000001",sid="12345678-1234-1234-1234-000000000002";
 const session=(session_id:string)=>({user:{id},access_token:"x."+btoa(JSON.stringify({sub:id,session_id})).replaceAll("=","")+".x"});
 const identity={telegram_id:"100"};
 eq(sameR5SessionBinding(session(sid),identity,session(sid),identity),true);
 eq(sameR5SessionBinding(session(sid),identity,session(id),identity),false);
 eq(sameR5SessionBinding(session(sid),identity,session(sid),{telegram_id:"101"}),false);
 eq(sameR5SessionBinding(null,identity,null,identity),false);
});

Deno.test("R5 display callback exceptions cannot block terminal cleanup",async()=>{
 let terminated=0,verified=0;
 const p="offchain-test-v1:"+"a".repeat(64),clock=1700000000;
 const controller=createR5WalletSession({payload:p,deadline:clock+110,now:()=>clock,current:()=>null,verify:async()=>{verified++;return true},onState:()=>{throw Error("synthetic display failure")},terminate:()=>{terminated++}});
 controller.close();controller.close();await controller.observe(null);
 eq(controller.state(),"disconnected");eq(terminated,1);eq(verified,0);
});
