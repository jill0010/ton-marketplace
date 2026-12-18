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
