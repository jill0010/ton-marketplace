import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileMainnetOnce } from "./v3-mainnet-order-reconciliation-worker.mjs";
const url = "https://example.supabase.co/functions/v1/admin-reconcile-v3-mainnet-orders";
const anonKey = "a".repeat(32), token = "b".repeat(48);
test("S09 production observer requests only unfinalized order scan", async () => {
  const result = await reconcileMainnetOnce({ url, anonKey, token,
    fetcher: async (_url, options) => {
      assert.equal(options.method, "POST");
      if (_url.endsWith("/admin-index-v3-mainnet-orders")) {
        assert.equal(options.body, JSON.stringify({ mode: "index" }));
        return { ok: true, json: async () => ({
          success: true, scanned: 1, inserted: 1, receipts: 1,
          maySign: false, mayBroadcast: false,
        }) };
      }
      assert.equal(options.body, JSON.stringify({ mode: "scan" }));
      assert.equal(options.headers["x-v3-reconcile-token"], token);
      return { ok: true, json: async () => ({ success: true,
        scanned: 2, found: 1, persisted: 1, maySign: false, mayBroadcast: false }) };
    },
  });
  assert.equal(result.ordersCreated, 1);
  assert.equal(result.found, 1);
  assert.equal(result.mayBroadcast, false);
});
test("S09 observer fails closed on redirect, insecure URL or broadcast claim", async () => {
  await assert.rejects(reconcileMainnetOnce({ url: url.replace("https:", "http:"),
    anonKey, token, fetcher: async () => { throw Error("not called"); } }));
  await assert.rejects(reconcileMainnetOnce({ url, anonKey, token,
    fetcher: async (_url) => ({
      ok: true, json: async () => _url.endsWith("/admin-index-v3-mainnet-orders")
        ? { success: true, scanned: 0, inserted: 0, receipts: 0,
          maySign: false, mayBroadcast: false }
        : { success: true, scanned: 1, found: 1, persisted: 1,
          maySign: false, mayBroadcast: true },
    }) }));
});
