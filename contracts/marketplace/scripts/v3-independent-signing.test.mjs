import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { beginCell, Dictionary } from "@ton/core";
import { signApprovedStatement, aggregateQuorum } from "./v3-independent-signing.mjs";
const statement = beginCell().storeUint(123, 32).endCell();
const other = beginCell().storeUint(124, 32).endCell();
const packets = [0,1,2].map(i => signApprovedStatement(statement, statement.hash().toString("hex"), i, randomBytes(32).toString("hex")));
const keys = packets.map(p => p.publicKey);
test("three detached signatures encode verifier ABI", () => {
  const bundle = aggregateQuorum(statement, keys, [...packets].reverse());
  const dict = bundle.beginParse().loadDict(Dictionary.Keys.Uint(8), Dictionary.Values.Cell());
  assert.equal(dict.size, 3);
  for (const p of packets) assert.equal(dict.get(p.index).beginParse().loadBuffer(64).toString("hex"), p.signature);
});
test("rejects insufficient and duplicate signers", () => {
  assert.throws(() => aggregateQuorum(statement, keys, packets.slice(0,2)));
  assert.throws(() => aggregateQuorum(statement, keys, [packets[0],packets[0],packets[2]]));
  assert.throws(() => aggregateQuorum(statement, [keys[0],keys[0],keys[2]], packets));
});
test("rejects altered statement and unapproved signing", () => {
  assert.throws(() => aggregateQuorum(other, keys, packets));
  assert.throws(() => signApprovedStatement(other, statement.hash().toString("hex"), 0, randomBytes(32).toString("hex")));
});
test("rejects wrong trusted key and forged signature", () => {
  assert.throws(() => aggregateQuorum(statement, [...keys].reverse(), packets));
  assert.throws(() => aggregateQuorum(statement, keys, [{...packets[0],signature:"00".repeat(64)},...packets.slice(1)]));
});
