import test from "node:test";
import assert from "node:assert/strict";
import { assessRecipientCredit, checkRecipientCredit } from "./verify-v3-recipient-credit.mjs";
const recipient = "0:" + "1".repeat(64);
const source = "0:" + "2".repeat(64);
const messageHash = "a".repeat(64);
const expected = { recipient, source, messageHash, amountNano: "200000000" };
const tx = { account: recipient, hash: "b".repeat(64), lt: "123", aborted: false,
  compute_phase: { success: true }, in_msg: { source, hash: messageHash, value: "200000000" } };
test("recipient credit requires matching successful inbound transfer", () => {
  assert.equal(assessRecipientCredit([tx], expected).verified, true);
  assert.equal(assessRecipientCredit([], expected).verified, false);
  assert.equal(assessRecipientCredit([tx, tx], expected).reason, "DUPLICATE_INBOUND_MESSAGE");
  assert.equal(assessRecipientCredit([{ ...tx, aborted: true }], expected).verified, false);
  assert.equal(assessRecipientCredit([{ ...tx, in_msg: { ...tx.in_msg, value: "199999999" } }], expected).reason, "AMOUNT_MISMATCH");
  assert.equal(assessRecipientCredit([{ ...tx, in_msg: { ...tx.in_msg, source: recipient } }], expected).reason, "SOURCE_MISMATCH");
});
test("credit lookup never requests wallet secrets or broadcasts", async () => {
  const result = await checkRecipientCredit(expected, async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, "testnet.toncenter.com");
    assert.equal(parsed.pathname, "/api/v3/transactions");
    assert.equal(parsed.searchParams.get("account"), recipient);
    assert.equal(options.method, "GET");
    return { ok: true, json: async () => ({ transactions: [tx] }) };
  });
  assert.equal(result.verified, true);
  assert.equal(result.readOnly, true);
});

test("plain wallet inbound credit may skip compute, but missing or failed phases are rejected", () => {
  assert.equal(assessRecipientCredit([{ ...tx, compute_phase: { skipped: true } }], expected).verified, true);
  assert.equal(assessRecipientCredit([{ ...tx, compute_phase: { skipped: true }, action_phase: { success: false } }], expected).verified, false);
  assert.equal(assessRecipientCredit([{ ...tx, compute_phase: { skipped: true, success: false } }], expected).verified, false);
  assert.equal(assessRecipientCredit([{ ...tx, compute_phase: {} }], expected).verified, false);
  assert.equal(assessRecipientCredit([{ ...tx, compute_phase: null }], expected).verified, false);
  assert.equal(assessRecipientCredit([{ ...tx, compute_phase: { skipped: true }, aborted: true }], expected).verified, false);
});

import {beginCell} from "@ton/core";
test("recipient message body digest is distinct from the full message hash and missing bodies never become proof",()=>{
  const body=beginCell().storeUint(0x72730506,32).storeUint(1,64).endCell();
  const withBody={...tx,in_msg:{...tx.in_msg,message_content:{body:body.toBoc().toString("base64")}}};
  const result=assessRecipientCredit([withBody],expected);
  assert.equal(result.verified,true);
  assert.equal(result.recipientMessageBodyHash,body.hash().toString("hex"));
  assert.notEqual(result.recipientMessageBodyHash,result.inboundMessageHash);
  assert.equal(assessRecipientCredit([tx],expected).recipientMessageBodyHash,null);
  const malformed={...tx,in_msg:{...tx.in_msg,message_content:{body:"not a BOC"}}};
  assert.equal(assessRecipientCredit([malformed],expected).recipientMessageBodyHash,null);
});
