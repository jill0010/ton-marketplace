import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {offchainUploadTypes,parseOffchainUploadHandle,validOffchainProposedPrice} from "../src/lib/admin-offchain-upload.ts";
import {assetFilter,marketPageFromSnapshot,offchainCatalogChangeKey,offchainInventoryTotal} from "../src/lib/offchain-asset-selection.ts";
import {observeOffchainCatalog} from "../src/lib/offchain-catalog-events.ts";
import {matchesAssetTab} from "../src/lib/market-filters.ts";
import {publicPeerHandle} from "../src/lib/username-view.ts";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("only the three explicit unminted types and public Telegram handles",()=>{
 assert.deepEqual(offchainUploadTypes.map(row=>row[0]),["channel","supergroup","bot"]);
 for(const x of ["@Test_Channel","https://t.me/Test_Channel","test_channel"])assert.equal(parseOffchainUploadHandle(x),"test_channel");
 for(const x of ["https://evil.test/test","https://t.me/+invite","https://t.me/test/1","https://t.me/test?start=1","https://t.me.evil.test/test","1234:secret_token","@",""])assert.equal(parseOffchainUploadHandle(x),null);
});
test("optional, exact draft-only price",()=>{
 for(const x of ["","1","0.000000001","1000000000","95.45"])assert.equal(validOffchainProposedPrice(x),true);
 for(const x of ["0","-1","1e3","0.0000000001","1000000000.000000001","1000000001"])assert.equal(validOffchainProposedPrice(x),false);
});
test("root intake stays private and isolated from production listings, funds and NFT writes",()=>{
 const sql=read("supabase/operations/v4-offchain-admin-upload.sql");
 assert.match(sql,/require_operator_step\(\)/);assert.match(sql,/require_admin\(\)/);
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/where withdrawn_at is null/i);
 assert.doesNotMatch(sql,/\b(?:insert into|update|delete from)\s+public\./i);
 assert.doesNotMatch(sql,/grant\s+(?:select|insert|update|all)\s+on\s+v4_channel_admin_private\.asset_intake/i);
 const page=read("src/pages/OffchainUploadAdminPage.tsx");
 assert.match(page,/await confirmWallet\(\)/);assert.match(page,/保存登记草稿/);
 assert.match(page,/Bot 用户名不能证明所有权/);assert.match(page,/未公开挂牌/);
 assert.match(page,/same_name_records/);
 assert.match(read("src/components/AdminShell.tsx"),/未上链资产上传/);
 assert.match(read("src/App.tsx"),/path="\/admin\/offchain-upload"/);
});


test("administrator manual publication is a signed, independent, versioned display path",()=>{
 const sql=read("supabase/operations/v4-offchain-admin-upload-manual.sql");
 assert.match(sql,/require_operator_step\(\)/);
 assert.match(sql,/p_authorized is distinct from true/);
 assert.match(sql,/asset_manual_publication enable row level security/);
 assert.match(sql,/i.withdrawn_at is null and not v4_channel_admin_private.manual_publication_conflict/);
 assert.match(sql,/r.scope in \('listing','all_intake'\)/);
 assert.match(sql,/o.state in \('reserved','pilot_locked'\)/);
 assert.doesNotMatch(sql,/\b(?:insert into|update|delete from)\s+public\./i);
 const page=read("src/pages/OffchainUploadAdminPage.tsx");
 assert.match(page,/v4_admin_offchain_manual_publish/);
 assert.match(page,/已获该商品的合法销售授权/);
 assert.match(page,/disabled=\{busy\|\|!authorized\}/);
 const edge=read("supabase/functions/v4-offchain-catalog/index.ts");
 assert.ok(edge.indexOf('V4_OFFCHAIN_CATALOG_ENABLED')<edge.indexOf('body.manual_only===true'));
 assert.ok(edge.indexOf('V4_OFFCHAIN_OBSERVER_ENABLED')<edge.indexOf('body.manual_only===true'));
 assert.match(edge,/manual:true,items:manual.data,reservationsEnabled:false,purchaseIntentsEnabled:false,paymentEnabled:false/);
 assert.match(read("src/lib/offchain-market.ts"),/data.manual!==true/);
 const display=read("src/components/OffchainHomeListings.tsx");
 assert.match(display,/item.source==="customer"\?"\/channels\/"/);
 assert.doesNotMatch(display,/ManualOffchainDisplay|OffchainPurchaseIntent/);
});

test("unified storefront keeps a privileged attestation distinct from customer proof and checkout",()=>{
 const sql=read("supabase/operations/v4-offchain-admin-upload-unified.sql");
 assert.match(sql,/ownership_confirmed boolean not null default false/);
 assert.match(sql,/p_ownership_verified is distinct from true/);
 assert.match(sql,/require_operator_step\(\)/);
 assert.match(sql,/prev.price_nano=n and prev.ownership_confirmed/);
 assert.match(sql,/null::text,i.username/);
 assert.match(sql,/manual_publication_conflict\(i.username\)/);
 assert.match(sql,/c.checked_at>now\(\)-interval '3 minutes'/);
 assert.match(sql,/c.price_nano>=v4_channel_admin_private.minimum_price\(\)/);
 assert.match(sql,/v4_offchain_group_trade_enabled\(\)/);
 assert.match(sql,/not v4_channel_admin_private.blocked\(null,c.chat_id,c.seller_telegram_id\)/);
 assert.doesNotMatch(sql,/\b(?:insert into|update|delete from)\s+public\./i);
 const edge=read("supabase/functions/v4-offchain-catalog/index.ts");
 assert.ok(edge.indexOf('V4_OFFCHAIN_CATALOG_ENABLED')<edge.indexOf('body.unified===true'));
 assert.ok(edge.indexOf('V4_OFFCHAIN_OBSERVER_ENABLED')<edge.indexOf('body.unified===true'));
 assert.match(edge,/unified:true,items:catalog.data.items,total:catalog.data.total,matched:catalog.data.matched,reservationsEnabled:false,purchaseIntentsEnabled:false,paymentEnabled:false/);
 const home=read("src/pages/HomePage.tsx"),display=read("src/components/OffchainHomeListings.tsx");
 assert.match(home,/unifiedOffchainCatalog\(marketKind,marketQuery,marketSort,marketOffset\)/);
 assert.equal(offchainInventoryTotal(undefined,null),null);
 assert.equal(offchainInventoryTotal(undefined,73),73);
 assert.equal(offchainInventoryTotal({peers:[]},73),0);
 assert.equal(offchainInventoryTotal({peers:Array(55)},73),55);
 assert.match(display,/item.ownership_verified\?t\("Ownership verified","所有权已验证"\):t\("Listing approved","挂牌已核准"\)/);
 assert.match(display,/offset\+marketPageSize>=matched/);
 assert.match(read("src/pages/OffchainUploadAdminPage.tsx"),/p_ownership_verified:true/);
});


test("complete unified public snapshot switches, filters and sorts without changing total",()=>{
 const rows=[
  {source:"customer",chat_id:"-1001",chat_type:"channel",username:"ordinary",title:"普通频道",price_nano:"20000000000",checked_at:"2026-12-18T14:20:00Z",reserved:false,ownership_verified:true},
  {source:"manual",chat_type:"supergroup",username:"manual",title:"人工群组",price_nano:"101000000000",checked_at:"2026-12-18T14:19:00Z",reserved:false,ownership_verified:true},
  {source:"manual",chat_type:"bot",username:"other_bot",title:"Bot",price_nano:"30000000000",checked_at:"2026-12-18T14:18:00Z",reserved:false,ownership_verified:true}
 ];
 const snapshot={available:true,total:3,matched:3,items:rows};
 const view=(kind="all",q="",sort="recent",offset=0)=>marketPageFromSnapshot(snapshot,kind,q,sort,offset);
 assert.equal(view(),snapshot);
 assert.deepEqual(view("all","","price_desc").items.map(x=>x.username),["manual","other_bot","ordinary"]);
 assert.deepEqual(view("all","","price_asc").items.map(x=>x.username),["ordinary","other_bot","manual"]);
 assert.equal(view("supergroup","@MANUAL").items[0].ownership_verified,true);
 assert.equal(view("supergroup").total,3);assert.equal(view("supergroup").matched,1);
 assert.equal(view("all","人工群组").matched,1);
 assert.equal(view("all","@@manual").matched,0);
 assert.equal(view("all","not found").matched,0);assert.equal(view("all","not found").total,3);
 assert.deepEqual(snapshot.items,rows);
 const partial={...snapshot,total:51,matched:51};
 assert.equal(marketPageFromSnapshot(partial,"all","","recent",0),partial);
 for(const args of [["all","","price_asc",0],["supergroup","","recent",0],["all","manual","recent",0],["all","","recent",50]])assert.equal(marketPageFromSnapshot(partial,...args),null);
 assert.equal(marketPageFromSnapshot({...snapshot,available:false},"all","","recent",0),null);
});

test("home keeps the unified inventory count independent of page loading and refreshes signed changes",()=>{
 const home=read("src/pages/HomePage.tsx"),admin=read("src/pages/OffchainUploadAdminPage.tsx");
 const base=home.slice(home.indexOf("// Prefetch the unfiltered display catalog"),home.indexOf("// Small complete catalogs"));
 assert.match(base,/unifiedOffchainCatalog\("all","","recent",0\)/);
 assert.match(home,/offchainTotal === null && offchainBaseStatus === "loading"/);
 assert.doesNotMatch(home,/setOffchainTotal\(0\)|setOffchainBase\(null\)/);
 const items=Array.from({length:50},(_,i)=>({chat_type:i===49?"bot":i%2?"channel":"supergroup",username:"u"+i}));
 const full={available:true,total:50,matched:50,items};
 const partial={...full,total:51,matched:51};
 for(const type of ["channel","supergroup"]){
  assert.equal(assetFilter(null,type,50).offset,50);
  const paged=assetFilter(partial,type,50);
  assert.deepEqual(paged,{paginated:true,kind:type,offset:50});
  assert.equal(marketPageFromSnapshot(partial,paged.kind,"","recent",paged.offset),null);
  const local=assetFilter(full,paged.kind,paged.offset);
  assert.deepEqual(local,{paginated:false,kind:"peers",offset:0});
  const page=marketPageFromSnapshot(full,"all","","recent",local.offset);
  assert.deepEqual(page.items.filter(row=>matchesAssetTab(row.chat_type,local.kind)),items.slice(0,49));
  assert.deepEqual(assetFilter(partial,local.kind,0),{paginated:true,kind:"all",offset:0});
 }
 assert.deepEqual(assetFilter(full,"bot",50),{paginated:false,kind:"bot",offset:0});
 assert.deepEqual(assetFilter(partial,"bot",50),{paginated:true,kind:"bot",offset:50});
 assert.match(home,/!offchainSelected\|\|offchainBaseStatus!=="ready"\|\|!offchainBase\?\.available\|\|localOffchainPage/);
 assert.match(home,/Date.now\(\)-offchainLastRead.current>30000/);
 assert.match(home,/items=\{offchainPage\?\.items\?\?\[\]\}/);
 assert.equal((admin.match(/notifyOffchainCatalogChanged\(\);/g)||[]).length,2);
 const headers=read("public/_headers");
 assert.match(headers,/^\/\n  Cache-Control: no-store$/m);
 assert.match(headers,/^\/index\.html\n  Cache-Control: no-store$/m);
});

test("published changes invalidate visible inventory only, resume on return and detach on cleanup",t=>{
 globalThis.window=new EventTarget();
 globalThis.document=Object.assign(new EventTarget(),{visibilityState:"visible"});
 t.after(()=>{delete globalThis.document;delete globalThis.window});
 const signal=key=>window.dispatchEvent(Object.assign(new Event("storage"),{key,newValue:"untrusted"}));
 let revision=0;
 const stop=observeOffchainCatalog(()=>revision++);
 signal("other");
 assert.equal(revision,0);
 signal(offchainCatalogChangeKey);
 assert.equal(revision,1);
 document.visibilityState="hidden";
 signal(offchainCatalogChangeKey);
 assert.equal(revision,1);
 document.visibilityState="visible";
 document.dispatchEvent(new Event("visibilitychange"));
 assert.equal(revision,2);
 window.dispatchEvent(new Event("online"));
 assert.equal(revision,3);
 stop();
 signal(offchainCatalogChangeKey);
 document.dispatchEvent(new Event("visibilitychange"));
 window.dispatchEvent(new Event("online"));
 assert.equal(revision,3);
 // A remount must not accumulate listeners or lose subsequent invalidations.
 const detach=observeOffchainCatalog(()=>revision++);
 signal(offchainCatalogChangeKey);
 signal(offchainCatalogChangeKey);
 assert.equal(revision,5);
 detach();
 signal(offchainCatalogChangeKey);
 assert.equal(revision,5);
});

test("manual and customer detail use one public page without advertising metadata or fabricated audit dates",()=>{
 const app=read("src/App.tsx"),home=read("src/components/OffchainHomeListings.tsx"),page=read("src/pages/OffchainMarketPage.tsx"),client=read("src/lib/offchain-market.ts"),edge=read("supabase/functions/v4-offchain-catalog/index.ts");
 assert.match(app,/path="\/channels\/manual\/:manualUsername"[^\n]*OffchainMarketPage/);
 assert.match(app,/path="\/channels\/:chatId"[^\n]*OffchainMarketPage/);
 assert.match(home,/"\/channels\/manual\/"\+encodeURIComponent\(item.username\)/);
 assert.doesNotMatch(home,/manualDetail|setManualDetail|role="dialog"|item\.title/);
 for(const kind of ["channel","group","bot"]){
  assert.equal(publicPeerHandle(kind,"Group_42"),"@Group_42");
  assert.equal(publicPeerHandle(kind,"https://example.org"),"—");
 }
 assert.match(page,/publicPeerHandle\(kind,\s*c\?\.username\)/);
 assert.doesNotMatch(page,/c\??\.title|avatar_data|<img|info\??\.description|Last verified|checked_at|published_at|Math\.random|Date\.now\(/);
 // Rendered fields and the transfer warning are exercised by the W08 browser fixture.
 assert.match(page,/variant="offchain"/);
 assert.match(page,/c\.ownership_verified\s*===\s*true\s*\?\s*"verified"\s*:\s*"unknown"/);
 assert.match(page,/c\.source\s*===\s*"customer"\s*&&\s*intentEnabled\s*&&\s*!c\.reserved\s*&&\s*!held/);
 assert.match(page,/offchainDetail\(chatId, manualUsername\)/);
 assert.match(page,/setListing\(r\.listing\)/);
 assert.match(client,/data\.manualDetail!==true/);
 assert.match(client,/item\.username!==username\|\|"chat_id" in item/);
 assert.match(client,/listing:item\?\?null,purchaseIntentsEnabled:false/);
 assert.match(edge,/\.select\("member_count,fetched_at"\)/);
 assert.doesNotMatch(edge,/avatar_data|description/);
 assert.ok(edge.indexOf('V4_OFFCHAIN_OBSERVER_ENABLED')<edge.indexOf('body.manual_username!==undefined'));
 assert.match(edge,/manualDetail:true,items:manualDetail.data,reservationsEnabled:false,purchaseIntentsEnabled:false,paymentEnabled:false/);
 const sql=read("supabase/operations/v4-offchain-admin-upload-detail.sql");
 assert.match(sql,/i\.username=p_username/);
 assert.match(sql,/order by a\.version desc limit 1/);
 assert.match(sql,/i\.withdrawn_at is null and not v4_channel_admin_private\.manual_publication_conflict/);
 assert.match(sql,/grant execute on function public\.v4_offchain_manual_detail\(text\) to service_role/);
 assert.doesNotMatch(sql,/\b(?:insert into|update|delete from)\s+|published_at|checked_at|random\(/i);
 assert.match(read("public/_headers"),/^\/channels\/\*\n  Cache-Control: no-store$/m);
});
