import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {reconstructFixture} from "./verify-existing-channel-testnet-fixture.mjs";
test("reject synthetic or changed code before reconstructing the funded fixture",()=>{
 assert.throws(()=>reconstructFixture(beginCell().endCell()),/Compiled fixture code changed/);
});
