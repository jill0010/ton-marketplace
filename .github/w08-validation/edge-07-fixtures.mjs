/*
 REVIEW ONLY: NOT EXECUTED; syntax check only. Requires a separately approved exact, frozen
 Edge graph and isolated no-network environment. Run only after per-entry
 TON -> Zod identity proof, explicit owner compatibility exception (if
 required), fixed tools, and no business credentials. Never run against a
 real endpoint; each request is answered by an adapter. No signing/transfer.
 This is a compatibility qualification fixture, NOT a production import.
*/
import * as sdk from "npm:@ton/ton@16.3.0";
import { Address, beginCell, contractAddress } from "npm:@ton/core@0.63.1";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";

const endpoint = "https://w08-offline-fixture.invalid";
const address = Address.parseRaw("0:" + "00".repeat(32));
// Independently encoded TON friendly zero address (tag 0x11, wc 0, CRC16-XMODEM).
const expectedAddress = "EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c";
assert.equal(address.toString(), expectedAddress);
const publicKey = Buffer.alloc(32, 0x42); // synthetic public bytes, not a private key
let called = 0;
const clone = v => JSON.parse(JSON.stringify(v));
function makeV3(response, status = 200, reject = false, expectedArgs = []) {
  return new sdk.TonClient({
    endpoint,
    httpAdapter: async config => {
      assert.equal(config.url, endpoint);
      assert.equal(String(config.method).toLowerCase(), "post");
      const payload = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
      assert.equal(payload.method, "runGetMethod");
      assert.equal(payload.params.method, "synthetic_read");
      assert.equal(payload.id, "1");
      assert.equal(payload.jsonrpc, "2.0");
      assert.equal(payload.params.address, expectedAddress);
      assert.deepEqual(payload.params.stack, expectedArgs);
      called++;
      if (reject) throw new Error("SYNTHETIC_TRANSPORT_REFUSAL");
      return { data: clone(response), status, statusText: "fixture", headers: {}, config };
    }
  });
}
const valid = { ok: true, result: { gas_used: 10, exit_code: 0, stack: [["num", "0x2a"]] } };
const cases = [
  ["valid-number-stack", valid, 200, false, null],
  ["invalid-missing-stack", {ok:true, result:{gas_used:10, exit_code:0}}, 200, false, /Malformed response/],
  ["invalid-gas-type", {ok:true, result:{...valid.result,gas_used:"10"}}, 200, false, /Malformed response/],
  ["jsonrpc-refusal", {ok:false,error:"synthetic"}, 200, false, /Received error/],
  ["non-200", valid, 503, false, /Received error/],
  ["nonzero-method-exit", {ok:true,result:{...valid.result,exit_code:7}}, 200, false, /exit_code: 7/],
  ["unrecognized-stack-entry", {ok:true,result:{...valid.result,stack:[["unrecognized","0"]]}}, 200, false, {message:"Unsupported stack item type: unrecognized"}],
  ["adapter-refusal", valid, 200, true, /SYNTHETIC_TRANSPORT_REFUSAL/],
];
for (const [name, response,status,reject,error] of cases) {
  const before=called, client=makeV3(response,status,reject);
  if (error) await assert.rejects(()=>client.runMethod(address,"synthetic_read"),error);
  else {
    const result=await client.runMethod(address,"synthetic_read");
    assert.equal(result.gas_used,10);
    assert.equal(result.stack.readBigNumber(),42n);
  }
  assert.equal(called,before+1);
  console.log("TON_V3_ADAPTER_FIXTURE",name,"PASS");
}
// Published HttpApi.js:253/322 serializes integers as decimal strings;
// published TonClient.js:308–354 parses null, BOC slice/cell and integer items.
// These are actual SDK calls with synthetic adapter responses, not network calls.
{
  const before=called;
  const client=makeV3({ok:true,result:{gas_used:10,exit_code:0,
    stack:[["num","-0x2a"],["num","0x20000000000001"],["num","0x11"]]}},
    200,false,[["num","-42"],["num","9007199254740993"]]);
  const result=await client.runMethod(address,"synthetic_read",
    [{type:"int",value:-42n},{type:"int",value:9007199254740993n}]);
  assert.equal(result.stack.readBigNumber(),-42n);
  assert.equal(result.stack.readBigNumber(),9007199254740993n);
  assert.equal(result.stack.readNumber(),17); // seqno (safe integer)
  assert.equal(called,before+1);
  console.log("TON_V3_ADAPTER_FIXTURE","int-arguments-bigint-seqno","PASS");
}
{
  const before=called;
  const syntheticAddress=Address.parseRaw("0:"+"11".repeat(32));
  const encoded=beginCell().storeAddress(syntheticAddress).endCell().toBoc().toString("base64");
  const client=makeV3({ok:true,result:{gas_used:10,exit_code:0,
    stack:[["null",null],["slice",{bytes:encoded}],["cell",{bytes:encoded}],["null",null]]}});
  // Resolve and parse successfully first; reject null only at the required reader.
  const result=await client.runMethod(address,"synthetic_read");
  assert.equal(result.stack.readAddressOpt(),null);
  assert.equal(result.stack.readAddressOpt().toRawString(),"0:"+"11".repeat(32));
  assert.equal(result.stack.readAddress().toRawString(),"0:"+"11".repeat(32));
  assert.throws(()=>result.stack.readAddress(),Error);
  assert.equal(called,before+1);
  console.log("TON_V3_ADAPTER_FIXTURE","address-optional-required-null","PASS");
}
// Import and exercise V4's actual parsed-transaction codec (legacy one-arg
// record declaration at TonClient4.ts:932), with valid and invalid options.
const tx={address:"fixture",lt:"1",hash:"fixture",prevTransaction:{lt:"0",hash:"fixture"},
 time:1,outMessagesCount:0,oldStatus:"active",newStatus:"active",fees:"0",
 update:{oldHash:"fixture",newHash:"fixture"},inMessage:null,outMessages:[],
 parsed:{seqno:null,body:null,status:"success",dest:null,kind:"in",amount:"0",
  resolvedAddress:"fixture",bounced:false,mentioned:[]},
 operation:{address:"fixture",items:[],op:{type:"deposit",options:{memo:"synthetic"}}}};
function makeV4(op) {
  return new sdk.TonClient4({endpoint,httpAdapter:async config=>{
    assert.equal(config.url,endpoint+"/account/"+expectedAddress+"/tx/parsed/1/"+"__________________________________________8");
    assert.deepEqual(config.params,{count:1});
    assert.equal(String(config.method).toLowerCase(),"get");
    called++;
    return {data:{blocks:[],transactions:[{...clone(tx),operation:clone(op)}]},
      status:200,statusText:"fixture",headers:{},config};
  }});
}
for (const [name,op,invalid] of [
  ["options-absent",{...tx.operation,op:{type:"deposit"}},false],
  ["options-valid",tx.operation,false],
  ["options-invalid",{...tx.operation,op:{type:"deposit",options:{memo:12}}},true],
]) {
  const before=called; const client=makeV4(op);
  if (invalid) await assert.rejects(()=>client.getAccountTransactionsParsed(address,1n,Buffer.alloc(32,0xff),1),/Mailformed response/);
  else {
    const result=await client.getAccountTransactionsParsed(address,1n,Buffer.alloc(32,0xff),1);
    assert.deepEqual(result.transactions[0].operation,op);
  }
  assert.equal(called,before+1);console.log("TON_V4_ADAPTER_FIXTURE",name,"PASS");
}
// Address consistency only, no signing or on-chain access. Compare with an
// independently frozen historical expected-address fixture in the final gate
// when one with the same inputs has been obtained; do not claim it here.
const wallets=["WalletContractV1R1","WalletContractV1R2","WalletContractV1R3",
 "WalletContractV2R1","WalletContractV2R2","WalletContractV3R1","WalletContractV3R2",
 "WalletContractV4","WalletContractV5R1"];
for (const name of wallets) {
  const a=sdk[name].create({workchain:0,publicKey}), b=sdk[name].create({workchain:0,publicKey});
  assert.ok(a.address.equals(b.address));
  assert.ok(a.address.equals(contractAddress(0,a.init)));
  console.log("TON_WALLET_INIT_CONSISTENCY",name,"PASS");
}
assert.equal(called,cases.length+2+3);
console.log("RPC_FIXTURE_NO_NETWORK_ADAPTER_ONLY; FULL_GRAPH_AND_INDEPENDENT_WALLET_ORACLE_REQUIRED; NO_SIGNING");

// Exact additional package exports in the very same offline graph.
import { sha256_sync } from "npm:@ton/crypto@3.3.0";
import { wordlist } from "npm:@scure/bip39@2.4.0/wordlists/english.js";
import { validateMnemonic } from "npm:@scure/bip39@2.4.0";
import QRCode from "npm:qrcode@1.5.4";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";
assert.equal(Buffer.from(sha256_sync(Buffer.from("abc"))).toString("hex"),"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
assert.equal(typeof validateMnemonic,"function");
assert.equal(wordlist.length,2048);
assert.equal(wordlist[0],"abandon");
assert.equal(wordlist[2047],"zoo");
const png=await QRCode.toDataURL("W08 synthetic fixture");
assert.ok(png.startsWith("data:image/png;base64,"));
assert.equal(Buffer.from(png.split(",")[1],"base64").subarray(0,8).toString("hex"),"89504e470d0a1a0a");
console.log("EXACT_CRYPTO_WORDLIST_QRCODE_FIXTURE PASS");

// Same official 2.49.1 replacement for the four separately verified import
// anchors. Synthetic fetch only: no real CDN, Supabase, auth or storage calls.
for (const entry of ["admin-resolve-nft","getgems-catalog-sync","gift-public-details","telegram-nft-index-sync"]) {
 const seen=[];
 const syntheticFetch=async(input,init)=>{
   const req=new Request(input,init); const u=new URL(req.url);
   assert.equal(u.origin,"https://w08-supabase.invalid");
   assert.equal(req.headers.get("apikey"),"w08-synthetic-anon");
   let body;
   if(u.pathname==="/auth/v1/user" && req.method==="GET"){
     assert.equal(req.headers.get("authorization"),"Bearer w08-synthetic-user");
     body={id:"00000000-0000-0000-0000-000000000001",aud:"authenticated",role:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
   }else if(u.pathname==="/rest/v1/fixture_rows" && req.method==="GET"){
     assert.equal(u.searchParams.get("select"),"id"); assert.equal(u.searchParams.get("id"),"eq.1");
     body=[{id:1}];
   }else if(u.pathname==="/storage/v1/object/list/fixture" && req.method==="POST"){
     const params=await req.json();assert.equal(params.prefix,"synthetic");body=[];
   }else throw Error("unexpected synthetic Supabase request");
   seen.push(u.pathname);
   return new Response(JSON.stringify(body),{status:200,headers:{"Content-Type":"application/json"}});
 };
 const c=createClient("https://w08-supabase.invalid","w08-synthetic-anon",{
   auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
   global:{fetch:syntheticFetch}
 });
 const a=await c.auth.getUser("w08-synthetic-user");assert.equal(a.error,null);assert.equal(a.data.user.id,"00000000-0000-0000-0000-000000000001");
 const q=await c.from("fixture_rows").select("id").eq("id",1);assert.equal(q.error,null);assert.deepEqual(q.data,[{id:1}]);
 const s=await c.storage.from("fixture").list("synthetic");assert.equal(s.error,null);assert.deepEqual(s.data,[]);
 assert.equal(seen.length,3);
 console.log("SUPABASE_2_49_1_SYNTHETIC",entry,"PASS");
}
