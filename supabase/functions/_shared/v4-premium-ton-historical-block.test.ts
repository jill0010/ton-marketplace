import {premiumTonMasterchainHash as getHash} from "./v4-premium-ton-proof.ts";
const seq=110643082,root="b5414e424df62f7ec4ec276aba85d5b3977eabaa5ee913928cdad306fe7e6c86";
const provider={v2:"https://secondary.example/v2",v3:"https://secondary.example/v3"};
Deno.test("secondary 403 may use independent historical masterchain block, primary cannot",async()=>{
 const original=globalThis.fetch;const saved=new Map<string,string|undefined>();
 for(const [key,value] of Object.entries({V4_PREMIUM_TON_V2_PRIMARY:"https://primary.example/v2",V4_PREMIUM_TON_V3_PRIMARY:"https://primary.example/v3",V4_PREMIUM_TON_V2_SECONDARY:provider.v2,V4_PREMIUM_TON_V3_SECONDARY:provider.v3})){saved.set(key,Deno.env.get(key));Deno.env.set(key,value)}
 let invalid=false,calls=0;
 globalThis.fetch=async(input,init)=>{
  const u=new URL(String(input));if(u.hostname==="secondary.example")return new Response("",{status:403});
  if(u.hostname!=="tonapi.io"||init?.headers&&Object.keys(init.headers).some(k=>k.toLowerCase()==="x-api-key"))throw Error("unexpected fallback");
  calls++;return Response.json({global_id:invalid?-3:-239,workchain_id:-1,shard:"8000000000000000",seqno:seq,root_hash:root});
 };
 try{
  if(await getHash(provider,seq,true)!==root||calls!==1)throw Error("fallback mismatch");
  let rejected=false;try{await getHash(provider,seq,false)}catch{rejected=true}if(!rejected||calls!==1)throw Error("primary fallback allowed");
  invalid=true;rejected=false;try{await getHash(provider,seq,true)}catch{rejected=true}if(!rejected)throw Error("wrong chain accepted");
 }finally{globalThis.fetch=original;for(const [key,value] of saved){if(value===undefined)Deno.env.delete(key);else Deno.env.set(key,value)}}
});
