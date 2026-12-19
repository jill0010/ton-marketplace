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

import {collectibleAuctionScope} from "../supabase/functions/_shared/collectible-auction-scope.ts";
import {runAuctionBusinessRequest,publicAuctionRead} from "../src/lib/auction-business-scope.ts";
const r6Collectible={nft_address:"0:"+"a".repeat(64),collection_address:"0:"+"b".repeat(64),item_index:"9007199254740993",asset_type:"username"};
Deno.test("R6 E collectible exact identity separates three kinds, action, item, collection and network",()=>{
 const key=collectibleAuctionScope("save-draft",-239,r6Collectible);
 check(key&&key.includes("9007199254740993"),"missing exact large item index");
 for(const asset of [{...r6Collectible,asset_type:"phone_number"},{...r6Collectible,asset_type:"gift"},{...r6Collectible,item_index:"9007199254740992"},{...r6Collectible,nft_address:"0:"+"c".repeat(64)},{...r6Collectible,collection_address:"0:"+"c".repeat(64)}])check(collectibleAuctionScope("save-draft",-239,asset)!==key,"asset scope collision");
 check(collectibleAuctionScope("submit-listing",-239,r6Collectible)!==key&&collectibleAuctionScope("save-draft",-3,r6Collectible)===null,"action or network substituted");
 for(const asset_type of ["channel","supergroup","group","bot","native_gift"])check(collectibleAuctionScope("save-draft",-239,{...r6Collectible,asset_type})===null,"native adapter accepted as collectible");
 for(const item_index of [9007199254740992,"01",(1n<<256n).toString()])check(collectibleAuctionScope("save-draft",-239,{...r6Collectible,item_index})===null,"invalid index accepted");
});
Deno.test("R6 E wallet auction request refuses missing/replaced native session and unsupported actions",async()=>{
 const b={action:"my-bids",wallet:"0:"+"c".repeat(64)};
 let sent=0,reads=0;const send=async()=>{sent++;return {success:true,transactions_enabled:false,wallet:b.wallet}};
 await denied(()=>runAuctionBusinessRequest(b,async()=>null,()=>true,()=>at,send));
 await denied(()=>runAuctionBusinessRequest(b,async()=>++reads===1?session():session(other),()=>true,()=>at,send));
 await denied(()=>runAuctionBusinessRequest({...b,action:"alert-preference"},async()=>session(),()=>true,()=>at,send));
 check(sent===0&&publicAuctionRead("detail")&&!publicAuctionRead("my-bids"),"scope bypass");
});
Deno.test("R6 E exact captured bearer, immutable asset request and response scope",async()=>{
 const wallet="0:"+"c".repeat(64),asset={...r6Collectible},b={action:"save-draft",wallet,asset};const key=collectibleAuctionScope(b.action,-239,asset);
 const fresh=session(sid,at/1000+180);let reads=0;
 const result=await runAuctionBusinessRequest(b,async()=>{if(++reads===1){asset.item_index="2";return session()}return fresh},()=>true,()=>at,async(request,token)=>{
  check(token===fresh.access_token&&collectibleAuctionScope(request.action,-239,request.asset)===key,"request mutated or wrong bearer");
  return {success:true,transactions_enabled:false,wallet,asset_scope:key};
 });
 check(result.asset_scope===key,"bound result lost");
 for(const response of [{success:true,transactions_enabled:true,wallet,asset_scope:key},{success:true,transactions_enabled:false,wallet:"other",asset_scope:key},{success:true,transactions_enabled:false,wallet,asset_scope:collectibleAuctionScope("save-draft",-239,{...asset,asset_type:"gift"})}])await denied(()=>runAuctionBusinessRequest({...b,asset:r6Collectible},async()=>session(),()=>true,()=>at,async()=>response));
});
Deno.test("R6 E delayed auction result rejected after native replacement or local invalidation",async()=>{
 const b={action:"my-bids",wallet:"0:"+"c".repeat(64)};
 for(const change of ["session","lifetime"]){
  let current=session(),live=true;
  await denied(()=>runAuctionBusinessRequest(b,async()=>current,()=>live,()=>at,async()=>{if(change==="session")current=session(other);else live=false;return {success:true,transactions_enabled:false,wallet:b.wallet}}));
 }
});

import {createAuctionPageScope,auctionPageMatches,auctionDraftTarget,auctionDetailTarget,runAuctionPageRequest} from "../src/lib/auction-page-scope.ts";
const pageWallet="0:"+"c".repeat(64),pageAuction="44444444-4444-4444-8444-444444444444",otherAuction="55555555-5555-4555-8555-555555555555";
Deno.test("R6 E displayed auction page cannot adopt a new native session at click",async()=>{
 const scope=createAuctionPageScope(pageWallet,auctionDetailTarget(pageAuction)!,session(),at)!;
 let sent=0;const b={action:"set-subscription",wallet:pageWallet,id:pageAuction,enabled:true};
 await denied(()=>runAuctionPageRequest(scope,b,async()=>session(other),()=>true,()=>at,async()=>{sent++;return {success:true,transactions_enabled:false,wallet:pageWallet,auction_ref:pageAuction}}));
 check(sent===0&&!auctionPageMatches(scope,session(other),at),"page adopted replacement");
 check(createAuctionPageScope(pageWallet,"history",null,at)===null,"missing session established page");
});
Deno.test("R6 E page binds wallet, collectible item, object and action before dispatch",async()=>{
 const detail=createAuctionPageScope(pageWallet,auctionDetailTarget(pageAuction)!,session(),at)!;
 const draft=createAuctionPageScope(pageWallet,auctionDraftTarget(r6Collectible)!,session(),at)!;
 let sent=0;const send=async()=>{sent++;return {}};
 for(const b of [{action:"subscription",wallet:pageWallet,id:otherAuction},{action:"subscription",wallet:"0:"+"d".repeat(64),id:pageAuction},{action:"my-bids",wallet:pageWallet}])await denied(()=>runAuctionPageRequest(detail,b,async()=>session(),()=>true,()=>at,send));
 for(const asset of [{...r6Collectible,item_index:"2"},{...r6Collectible,asset_type:"gift"},{...r6Collectible,asset_type:"bot"}])await denied(()=>runAuctionPageRequest(draft,{action:"submit-listing",wallet:pageWallet,asset},async()=>session(),()=>true,()=>at,send));
 check(sent===0,"cross page request dispatched");
});
Deno.test("R6 E page accepts same native refresh and captures exact response object",async()=>{
 const scope=createAuctionPageScope(pageWallet,auctionDetailTarget(pageAuction)!,session(),at)!;
 const fresh=session(sid,at/1000+180),b={action:"subscription",wallet:pageWallet,id:pageAuction};
 const result=await runAuctionPageRequest(scope,b,async()=>fresh,()=>true,()=>at,async(_request,token)=>{check(token===fresh.access_token,"wrong refreshed bearer");return {success:true,transactions_enabled:false,wallet:pageWallet,auction_ref:pageAuction}});
 check(result.auction_ref===pageAuction&&auctionPageMatches(scope,fresh,at),"same native scope failed");
 await denied(()=>runAuctionPageRequest(scope,b,async()=>fresh,()=>true,()=>at,async()=>({...result,auction_ref:otherAuction})));
});
Deno.test("R6 E page sealing and single operation lifetime reject delayed results",async()=>{
 const scope=createAuctionPageScope(pageWallet,auctionDetailTarget(pageAuction)!,session(),at)!,op=scope.begin()!;
 check(!!op&&scope.begin()===null,"overlapping mutation admitted");
 await denied(()=>runAuctionPageRequest(scope,{action:"set-subscription",wallet:pageWallet,id:pageAuction,enabled:true},async()=>session(),op.live,()=>at,async()=>{scope.seal();return {success:true,transactions_enabled:false,wallet:pageWallet,auction_ref:pageAuction}}));
 op.finish();check(!scope.live()&&!op.live()&&scope.begin()===null,"sealed page reopened");
});
Deno.test("R6 E finishing an operation never reopens stale scope or blocks next current operation",()=>{
 const scope=createAuctionPageScope(pageWallet,"history",session(),at)!,first=scope.begin()!;
 first.finish();const next=scope.begin()!;check(!first.live()&&next.live(),"operation lifetime mismatch");first.finish();check(next.live()&&scope.begin()===null,"old completion released new operation");next.finish();scope.seal();check(scope.begin()===null,"seal lost");
});

Deno.test("R6 E cancellation requires exact listing request observed on the collectible page",async()=>{
 const scope=createAuctionPageScope(pageWallet,auctionDraftTarget(r6Collectible)!,session(),at)!;
 const cancel=(id:string)=>({action:"cancel-listing",wallet:pageWallet,id});
 let calls=0;
 const send=async(b:Record<string,unknown>)=>{calls++;return {success:true,transactions_enabled:false,wallet:pageWallet,listing_request_id:b.id,cancelled:true}};
 const run=(b:Record<string,unknown>,dispatch=send)=>runAuctionPageRequest(scope,b,async()=>session(),()=>true,()=>at,dispatch);
 await denied(()=>run(cancel(pageAuction)));
 await runAuctionPageRequest(scope,{action:"my-listing-requests",wallet:pageWallet},async()=>session(),()=>true,()=>at,async()=>({success:true,transactions_enabled:false,wallet:pageWallet,items:[{...r6Collectible,id:pageAuction,state:"awaiting_deployment"},{...r6Collectible,item_index:"2",id:otherAuction,state:"awaiting_deployment"}]}));
 await denied(()=>run(cancel(otherAuction)));
 check(calls===0,"unobserved cancellation dispatched");
 await run(cancel(pageAuction));
 await denied(()=>run(cancel(pageAuction)));
 check(Number(calls)===1,"cancelled request replayed");
});

import {createFixedListingScope,runFixedListingRequest,verifyFixedListingSession} from "../src/lib/fixed-listing-scope.ts";
const fixedAsset={address:r6Collectible.nft_address,collection_address:r6Collectible.collection_address,item_index:r6Collectible.item_index,type:r6Collectible.asset_type};
const fixedTerms={expiresAt:0,anchorMicros:"0"},fixedReceipt={productId:"9007199254740993",queryId:"18446744073709551615",escrowId:"7"},norm=(x:string)=>x;
const fixed=()=>createFixedListingScope(createAuctionPageScope(pageWallet,"fixed-price-listing",session(),at)!,fixedAsset,"10",fixedTerms,norm);
const fixedBody={wallet_address:pageWallet,item_address:fixedAsset.address,collection_address:fixedAsset.collection_address,item_index:fixedAsset.item_index,kind:fixedAsset.type};
const v3Body={...fixedBody,price:"10",product_id:fixedReceipt.productId,query_id:fixedReceipt.queryId};
const v4Body={...fixedBody,price:"10",network_global_id:-239,sale_terms:fixedTerms};
Deno.test("R6 E fixed listing exact existing endpoint prepare status recover sync and wallet read",async()=>{
 const scope=fixed(),fresh=session(sid,at/1000+180);let sent=0;
 const call=(endpoint:string,body:Record<string,unknown>)=>runFixedListingRequest(scope,endpoint,body,fixedReceipt,norm,async()=>fresh,()=>true,()=>at,async(b,token)=>{check(token===fresh.access_token&&b.wallet_address===pageWallet,"wrong listing bearer");sent++;return {success:false,mayBroadcast:false}});
 await call("marketplace-v2-state",{...fixedBody,action:"next-listing-ids"});
 await call("marketplace-v2-state",{...fixedBody,action:"recover-unregistered-listing",product_id:fixedReceipt.productId,query_id:fixedReceipt.queryId});
 await call("marketplace-v2-state",{...v3Body,action:"escrow-registration"});
 await call("publish-nft-product",{...v3Body,escrow_id:fixedReceipt.escrowId});
 await call("marketplace-v2-state",{...v4Body,action:"v4-listing-prepare"});
 await call("marketplace-v2-state",{...v4Body,action:"v4-listing-status"});
 await call("publish-nft-product",{...v4Body,action:"v4-sync-listing",chain_version:"v4-mainnet",product_id:fixedReceipt.productId,query_id:fixedReceipt.queryId,escrow_id:fixedReceipt.escrowId});
 await call("nft-wallet-assets",{wallet_address:pageWallet});
 check(sent===8,"fixed listing endpoint count");scope.finish();
});
Deno.test("R6 E fixed listing rejects wallet collection item kind price terms network and receipt substitution",async()=>{
 const scope=fixed();let sent=0;
 const call=(endpoint:string,body:Record<string,unknown>)=>runFixedListingRequest(scope,endpoint,body,fixedReceipt,norm,async()=>session(),()=>true,()=>at,async()=>{sent++;return {}});
 for(const patch of [{wallet_address:"0:"+"e".repeat(64)},{collection_address:"0:"+"f".repeat(64)},{item_index:"9007199254740992"},{kind:"phone_number"},{kind:"native_gift"},{kind:"bot"},{price:"11"},{network_global_id:-3},{sale_terms:{...fixedTerms,anchorMicros:"1"}}])await denied(()=>call("marketplace-v2-state",{...v4Body,action:"v4-listing-status",...patch}));
 for(const patch of [{product_id:"1"},{query_id:"1"},{escrow_id:"8"},{query_id:18446744073709551615}])await denied(()=>call("publish-nft-product",{...v3Body,escrow_id:fixedReceipt.escrowId,...patch}));
 await denied(()=>call("marketplace-v2-state",{...fixedBody,action:"purchase-prepare"}));
 await denied(()=>call("nft-wallet-assets",{wallet_address:pageWallet,action:"send"}));
 check(sent===0,"invalid listing request dispatched");scope.finish();
});
Deno.test("R6 E fixed listing page denies replacement and missing session before any call or wallet check",async()=>{
 const scope=fixed();let sent=0;
 for(const value of [null,session(other),session(sid,at/1000+60,false),session(sid,at/1000-1)]){
  await denied(()=>runFixedListingRequest(scope,"marketplace-v2-state",{...fixedBody,action:"next-listing-ids"},undefined,norm,async()=>value,()=>true,()=>at,async()=>{sent++;return {}}));
  await denied(()=>verifyFixedListingSession(scope,async()=>value,()=>true,()=>at,async()=>{sent++;return true}));
 }
 check(sent===0,"replacement listing session admitted");scope.finish();
});
Deno.test("R6 E fixed listing immutable request and late session replacement reject response",async()=>{
 const scope=fixed(),b={...v4Body,sale_terms:{...fixedTerms},action:"v4-listing-status"};let current=session(),calls=0;
 await denied(()=>runFixedListingRequest(scope,"marketplace-v2-state",b,undefined,norm,async()=>{b.sale_terms.anchorMicros="999";return current},()=>true,()=>at,async(request)=>{check((request.sale_terms as {anchorMicros:string}).anchorMicros==="0","listing request mutation");calls++;current=session(other);return {success:true}}));
 check(calls===1,"expected one synthetic scoped request");scope.finish();
});
Deno.test("R6 E fixed listing independent three collectible kinds and operation mutual exclusion",async()=>{
 for(const kind of ["username","phone_number","gift"]){
  const page=createAuctionPageScope(pageWallet,"fixed-price-listing",session(),at)!;
  const scope=createFixedListingScope(page,{...fixedAsset,type:kind},"10",fixedTerms,norm);
  let deniedBusy=false;try{createFixedListingScope(page,fixedAsset,"10",fixedTerms,norm)}catch{deniedBusy=true}
  check(deniedBusy,"parallel listing operation admitted");
  await runFixedListingRequest(scope,"marketplace-v2-state",{...fixedBody,kind,action:"next-listing-ids"},undefined,norm,async()=>session(),()=>true,()=>at,async()=>({success:false}));
  page.seal();await denied(()=>verifyFixedListingSession(scope,async()=>session(),()=>true,()=>at,async()=>true));scope.finish();
 }
});

import {readObservedInventory,observedInventoryAsset,withInventoryPage} from "../src/lib/observed-nft-inventory.ts";
const inventoryPage=()=>createAuctionPageScope(pageWallet,"fixed-price-listing",session(),at)!;
const inventoryItem=(kind="username")=>({...fixedAsset,type:kind,collection_authorized:true});
const inventoryResult=(items:unknown[],patch:Record<string,unknown>={})=>({error:null,data:{success:true,wallet_address:pageWallet,items,partial:false,truncated:false,authorization_unavailable:false,...patch}});
Deno.test("R6 E live inventory authorization is exact object and native page, never serialized cache",async()=>{
 const page=inventoryPage(),item=inventoryItem(),copy=structuredClone(item);
 check(!observedInventoryAsset(page,item,norm),"unobserved asset admitted");
 await readObservedInventory(page,pageWallet,norm,async()=>session(),()=>true,()=>at,async token=>{check(token===session().access_token,"inventory bearer");return inventoryResult([item])});
 check(observedInventoryAsset(page,item,norm)&&!observedInventoryAsset(page,copy,norm)&&!observedInventoryAsset(inventoryPage(),item,norm),"inventory authority transferred");
 item.item_index="2";check(!observedInventoryAsset(page,item,norm),"modified item admitted");
 page.seal();check(!observedInventoryAsset(page,item,norm),"sealed inventory admitted");
});
Deno.test("R6 E partial truncated unavailable and wrong-wallet inventory cannot authorize a listing",async()=>{
 const page=inventoryPage(),item=inventoryItem();
 for(const patch of [{partial:true},{truncated:true},{authorization_unavailable:true}]){
  await readObservedInventory(page,pageWallet,norm,async()=>session(),()=>true,()=>at,async()=>inventoryResult([item],patch));
  check(!observedInventoryAsset(page,item,norm),"incomplete inventory admitted");
 }
 await denied(()=>readObservedInventory(page,pageWallet,norm,async()=>session(),()=>true,()=>at,async()=>inventoryResult([item],{wallet_address:"0:"+"e".repeat(64)})));
 check(!observedInventoryAsset(page,item,norm),"wrong wallet admitted");
});
Deno.test("R6 E inventory duplicate identity and failed refresh never preserve partial authority",async()=>{
 const page=inventoryPage(),item=inventoryItem();
 const run=(items:unknown[])=>readObservedInventory(page,pageWallet,norm,async()=>session(),()=>true,()=>at,async()=>inventoryResult(items));
 await run([item]);check(observedInventoryAsset(page,item,norm),"live observation missing");
 await denied(()=>run([item,structuredClone(item)]));
 check(!observedInventoryAsset(page,item,norm),"ambiguous response admitted");
});
Deno.test("R6 E superseded inventory response cannot revive prior snapshot",async()=>{
 const page=inventoryPage(),old=inventoryItem(),fresh=inventoryItem("gift");
 let release!:(v:ReturnType<typeof inventoryResult>)=>void,started!:()=>void;
 const ready=new Promise<void>(r=>started=r);
 const work=readObservedInventory(page,pageWallet,norm,async()=>session(),()=>true,()=>at,()=>{started();return new Promise<ReturnType<typeof inventoryResult>>(r=>release=r)});
 await ready;
 await readObservedInventory(page,pageWallet,norm,async()=>session(),()=>true,()=>at,async()=>inventoryResult([fresh]));
 release(inventoryResult([old]));await denied(()=>work);
 check(!observedInventoryAsset(page,old,norm)&&observedInventoryAsset(page,fresh,norm),"stale inventory replaced current result");
});
Deno.test("R6 E replacement session denies inventory and wallet proof before dispatch",async()=>{
 const page=inventoryPage();let sent=0;
 await denied(()=>withInventoryPage(page,pageWallet,norm,async()=>session(other),()=>true,()=>at,async()=>{sent++;return true}));
 await denied(()=>readObservedInventory(page,pageWallet,norm,async()=>session(other),()=>true,()=>at,async()=>{sent++;return inventoryResult([inventoryItem()])}));
 check(sent===0,"replacement scope dispatched");
});

import {fixedBuyerTarget,runFixedBuyerRequest,verifyBuyerPage,type BuyerListing} from "../src/lib/fixed-buyer-scope.ts";
import {fixedBuyerWallet} from "../supabase/functions/_shared/fixed-buyer-wallet.ts";
const buyerListing:BuyerListing={uuid:pageAuction,version:"v4-mainnet",productId:"9007199254740993",marketplace:"0:"+"a".repeat(64),item:"0:"+"b".repeat(64),seller:"0:"+"d".repeat(64),kind:"gift",price:"1000000000",anchor:"0"};
const buyerScope=()=>createAuctionPageScope(pageWallet,fixedBuyerTarget(buyerListing)!,session(),at)!;
const buyerStatus={product_id:buyerListing.productId,marketplace_address:buyerListing.marketplace,buyer_address:pageWallet};
const buyerResult={error:null,data:{success:true,network:"mainnet",found:false,product_id:buyerListing.productId,marketplace_raw:buyerListing.marketplace,buyer_wallet_raw:pageWallet,maySign:false,mayBroadcast:false}};
Deno.test("R6 E buyer status exact observed page and refreshed native bearer",async()=>{
 const page=buyerScope(),fresh=session(sid,at/1000+180);
 const r=await runFixedBuyerRequest(page,buyerListing,"marketplace-v3-mainnet-order-status",buyerStatus,norm,async()=>fresh,()=>true,()=>at,async(b,token)=>{check(token===fresh.access_token&&b.product_id===buyerListing.productId,"buyer bearer or product changed");return buyerResult});
 check(r.data.found===false,"status result missing");
});
Deno.test("R6 E buyer request rejects cross wallet product contract version and unsupported asset",async()=>{
 const page=buyerScope();let calls=0;
 const run=(l:BuyerListing,b:Record<string,unknown>)=>runFixedBuyerRequest(page,l,"marketplace-v3-mainnet-order-status",b,norm,async()=>session(),()=>true,()=>at,async()=>{calls++;return buyerResult});
 for(const b of [{...buyerStatus,buyer_address:"0:"+"e".repeat(64)},{...buyerStatus,product_id:"9007199254740992"},{...buyerStatus,marketplace_address:buyerListing.item}])await denied(()=>run(buyerListing,b));
 for(const l of [{...buyerListing,version:"v3-mainnet" as const},{...buyerListing,kind:"native_gift"},{...buyerListing,kind:"bot"},{...buyerListing,price:"2"}])await denied(()=>run(l,buyerStatus));
 check(calls===0,"substituted buyer request dispatched");
});
Deno.test("R6 E buyer response substitution and replacement session fail closed",async()=>{
 const page=buyerScope();
 for(const patch of [{buyer_wallet_raw:buyerListing.seller},{product_id:"1"},{marketplace_raw:buyerListing.item},{maySign:true},{mayBroadcast:true}])await denied(()=>runFixedBuyerRequest(page,buyerListing,"marketplace-v3-mainnet-order-status",buyerStatus,norm,async()=>session(),()=>true,()=>at,async()=>({...buyerResult,data:{...buyerResult.data,...patch}})));
 let current=session();
 await denied(()=>runFixedBuyerRequest(page,buyerListing,"marketplace-v3-mainnet-order-status",buyerStatus,norm,async()=>current,()=>true,()=>at,async()=>{current=session(other);return buyerResult}));
 let sent=0;await denied(()=>verifyBuyerPage(page,buyerListing,async()=>session(other),()=>true,()=>at,async()=>{sent++;return true}));check(sent===0,"replacement wallet precheck admitted");
});
Deno.test("R6 E buyer intent and V4 quote retain exact price and nonpayment flags",async()=>{
 const page=buyerScope(),l=buyerListing;
 await runFixedBuyerRequest(page,l,"marketplace-v3-mainnet-purchase-intent",{...buyerStatus,product_uuid:l.uuid,price_nano:l.price,chain_version:l.version},norm,async()=>session(),()=>true,()=>at,async()=>({...buyerResult,data:{...buyerResult.data,price_nano:l.price,checkout_enabled:false}}));
 const quote={action:"v4-checkout-quote",network_global_id:-239,marketplace_address:l.marketplace,product_id:l.productId,item_address:l.item,seller_address:l.seller,price_nano:l.price};
 const response={error:null,data:{success:true,product_id:l.productId,chain_version:l.version,network_global_id:-239,marketplace_address:l.marketplace,nft_item_address:l.item,seller_address:l.seller,catalog_price_nano:l.price,checkout_enabled:false,maySign:false,mayBroadcast:false}};
 await runFixedBuyerRequest(page,l,"marketplace-v2-state",quote,norm,async()=>session(),()=>true,()=>at,async()=>response);
 await denied(()=>runFixedBuyerRequest(page,l,"marketplace-v2-state",quote,norm,async()=>session(),()=>true,()=>at,async()=>({...response,data:{...response.data,checkout_enabled:true}})));
});
Deno.test("R6 E canonical buyer proof rejects supplied address without live exact anonymous wallet",()=>{
 const u={id:"synthetic-actor",is_anonymous:true},row={wallet_identity_id:"synthetic-id",wallet_address:pageWallet,network:"-239",proof_expires_at:new Date(at+60000).toISOString()};
 check(fixedBuyerWallet(u,[row],pageWallet,norm,at),"exact buyer proof denied");
 for(const rows of [[],[row,row],[{...row,wallet_address:buyerListing.seller}],[{...row,network:"-3"}],[{...row,proof_expires_at:new Date(at).toISOString()}]])check(!fixedBuyerWallet(u,rows,pageWallet,norm,at),"invalid buyer proof admitted");
 check(!fixedBuyerWallet({...u,is_anonymous:false},[row],pageWallet,norm,at),"nonanonymous buyer admitted");
});
