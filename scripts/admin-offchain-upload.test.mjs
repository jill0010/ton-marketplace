import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {offchainUploadTypes,parseOffchainUploadHandle,validOffchainProposedPrice} from "../src/lib/admin-offchain-upload.ts";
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
 assert.match(home,/count:offchainCatalog.total/);
 assert.match(display,/item.ownership_verified\?t\("Ownership verified","所有权已验证"\):t\("Listing approved","挂牌已核准"\)/);
 assert.match(display,/offset\+marketPageSize>=matched/);
 assert.match(read("src/pages/OffchainUploadAdminPage.tsx"),/p_ownership_verified:true/);
});
