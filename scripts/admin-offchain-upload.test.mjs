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
 const display=read("src/components/OffchainHomeListings.tsx").split("function ManualOffchainDisplay")[1];
 assert.doesNotMatch(display,/\/channels\/|OffchainPurchaseIntent|navigate\(/);
 assert.match(read("src/components/OffchainHomeListings.tsx"),/Ownership not verified/);
});
