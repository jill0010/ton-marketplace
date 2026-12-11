import test from "node:test";import assert from "node:assert/strict";
import {Address,beginCell} from "@ton/core";
import {extractReviewedCode,testnetWallet} from "./nft-auction-enroll.mjs";
test("extract code by exact hash, not guessed field or ABI",()=>{
 const c=beginCell().storeUint(123,32).endCell(),hash=c.hash().toString("hex");
 assert.equal(extractReviewedCode({metadata:{code:c.toBoc().toString("base64")}},hash).hash().toString("hex"),hash);
 assert.throws(()=>extractReviewedCode({code:c.toBoc().toString("base64")},"a".repeat(64)));
});
test("reject mainnet-friendly and raw addresses at operator enrollment",()=>{
 const a=Address.parseRaw("0:"+"a".repeat(64));
 assert.equal(testnetWallet(a.toString({testOnly:true})),a.toRawString());
 assert.throws(()=>testnetWallet(a.toString({testOnly:false})));
 assert.throws(()=>testnetWallet(a.toRawString()));
});
