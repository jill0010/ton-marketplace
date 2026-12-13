// Run ONLY against disposable loopback Supabase CI. Never use real identities.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
const cfg=JSON.parse(readFileSync(process.argv[2],"utf8"));
const {API_URL:url,ANON_KEY:key,DB_URL:db}=cfg;
assert.match(url,/^http:\/\/(127\.0\.0\.1|localhost):54321$/);
assert.match(db,/^postgresql:\/\/[^@]+@(127\.0\.0\.1|localhost):54322\/postgres$/);
assert.ok(key);
const origin="http://localhost:5173",endpoint=url+"/functions/v1/v4-nft-auctions";
async function call(path,body,token=key,expected=200,extra={}){
 const r=await fetch(path,{method:"POST",headers:{apikey:key,Authorization:"Bearer "+token,"Content-Type":"application/json",Origin:origin,...extra},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 const data=await r.json().catch(()=>null);
 if(path===endpoint&&expected===200){const cors=r.headers.get("access-control-allow-origin");assert.ok(cors===origin||cors==="*","Unexpected CORS origin");}
 assert.equal(r.status,expected,"Unexpected status for "+(body.action??"Auth/RPC")+" "+JSON.stringify(data?.error??data?.message??"").slice(0,200));
 return data;
}
// Kong may terminate OPTIONS itself with HTTP 200; an OPTIONS response
// does not prove that the actual Edge function has executed.
const preflight=await fetch(endpoint,{method:"OPTIONS",headers:{Origin:origin,apikey:key,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization,apikey,content-type"},signal:AbortSignal.timeout(15000)});
assert.ok([200,204].includes(preflight.status),"Unexpected gateway preflight status: "+preflight.status);
console.log("AUCTION_GATEWAY_PREFLIGHT_STATUS="+preflight.status);
const a=await call(url+"/auth/v1/signup",{}),b=await call(url+"/auth/v1/signup",{});
assert.ok(a.access_token&&b.access_token&&a.user?.id!==b.user?.id);
assert.match(a.user.id,/^[0-9a-f-]{36}$/);
assert.match(b.user.id,/^[0-9a-f-]{36}$/);
const req=(body,token=a.access_token,status=200)=>call(endpoint,body,token,status);
// Real authenticated read-only request is the readiness criterion.
const terms=await req({action:"terms"});
assert.equal(terms.success,true);
assert.equal(terms.transactions_enabled,false);
assert.equal(terms.terms.fee_bps,0);
assert.equal(terms.terms.step_bps,500);
assert.equal(terms.terms.minimum_step_nano,"10000000");
console.log("AUCTION_AUTHENTICATED_TERMS_OK=true");
assert.equal((await req({action:"catalog",filter:"live"})).items.length,0);
await req({action:"admin-list"},a.access_token,403);
await req({action:"bid-payment"},a.access_token,400);
await req({action:"terms"},"not-a-valid-token",401);
const buyer="0:"+"4".repeat(64),id="10000000-0000-0000-0000-000000000001";
await req({action:"my-bids",wallet:buyer},a.access_token,403);
// Seed only a synthetic wallet/session and auction in the disposable database.
// This is not a TON Proof, ownership or mainnet transaction acceptance test.
execFileSync("psql",[db,"-v","ON_ERROR_STOP=1"],{input:`
insert into private.wallet_identities(network,raw_address) values('-239','${buyer}');
insert into private.wallet_identity_sessions(auth_user_id,wallet_identity_id,proof_verified_at,proof_expires_at,wallet_version) select '${a.user.id}',id,now(),now()+interval '10 minutes','V5R1' from private.wallet_identities where raw_address='${buyer}';
insert into public.v4_nft_auctions(id,network_global_id,auction_address,auction_id,nft_address,seller_wallet,asset_type,title,opening_nano,buy_now_nano,minimum_step_nano,state,observed_at,evidence_hash,public_visible) values('${id}',-239,'0:'||repeat('1',64),'1','0:'||repeat('2',64),'0:'||repeat('3',64),'username','CI synthetic','1000000000','2000000000','10000000','waiting_bid',floor(extract(epoch from clock_timestamp()))::bigint,repeat('a',64),true);
notify pgrst,'reload schema';
`,stdio:["pipe","ignore","inherit"]});
const cat=await req({action:"catalog",filter:"live",kind:"username"});assert.equal(cat.items[0].id,id);
assert.equal((await req({action:"detail",id})).ownership.length,0);
const preview=await req({action:"bid-preview",id,wallet:buyer,kind:"bid",amount:"1.1"});
assert.equal(preview.quote.total_nano,"1300000000");assert.equal(preview.quote.preview_only,true);assert.equal(preview.transactions_enabled,false);
await req({action:"bid-preview",id,wallet:buyer,kind:"bid",amount:"0.9"},a.access_token,409);
await req({action:"bid-preview",id,wallet:buyer,kind:"bid",amount:"2"},a.access_token,409);
await req({action:"my-bids",wallet:buyer},b.access_token,403);
assert.deepEqual((await req({action:"my-listing-requests",wallet:buyer})).items,[]);
await req({action:"my-listing-requests",wallet:buyer},b.access_token,403);
await req({action:"cancel-listing",wallet:buyer,id},a.access_token,409);
await req({action:"submit-listing",wallet:buyer,revision:0,asset:{}},a.access_token,400);
assert.equal((await req({action:"set-subscription",id,wallet:buyer,enabled:true})).subscribed,true);
assert.equal((await req({action:"my-subscriptions",wallet:buyer})).items.length,1);
assert.equal((await req({action:"set-subscription",id,wallet:buyer,enabled:false})).subscribed,false);
const direct=await fetch(url+"/rest/v1/v4_auction_subscriptions?select=*",{headers:{apikey:key,Authorization:"Bearer "+a.access_token}});
assert.ok([401,403,404].includes(direct.status),"Private table unexpectedly accessible");
console.log("AUCTION_EDGE_INTEGRATION_OK=true; synthetic data only; transactions_enabled=false");
