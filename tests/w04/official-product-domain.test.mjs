import test from "node:test";
import assert from "node:assert/strict";
import {
  OFFICIAL_KINDS, normalizeOfficialIdentity, checkOfficialBatch, nextOfficialListingVersion, planOfficialIdentityRevision,
} from "../../supabase/functions/_shared/w04-official-product-domain.mjs";

const addr = (c) => "0:" + c.repeat(64);
const nft = (kind, c) => ({ kind, nftItemAddress: addr(c) });
const peer = (kind, peerId, publicHandle = "@Public_Example") => ({ kind, peerId, publicHandle });

test("all six categories, canonical NFT identity and existing number alias", () => {
  const input = [nft("username","a"), nft("phone_number","b"), nft("gift","c"),
    peer("channel","-100123"), peer("group","-100124"), peer("bot","12345")];
  const result = checkOfficialBatch(input);
  assert.deepEqual(result.map((r) => r.kind), OFFICIAL_KINDS);
  assert.equal(normalizeOfficialIdentity(nft("number","B")).key, result[1].key);
  assert.equal(result[3].publicHandle, "@public_example");
  assert.ok(Object.isFrozen(result) && result.every(Object.isFrozen));
});
test("stable identity independent of editable peer handle; kind cannot evade uniqueness", () => {
  assert.throws(() => checkOfficialBatch([nft("gift","A")], [nft("username","a")]), /W04_DUPLICATE_ASSET/);
  assert.throws(() => checkOfficialBatch([peer("channel","-100123","@New_Name")], [peer("group","-100123")]), /W04_DUPLICATE_ASSET/);
  assert.throws(() => checkOfficialBatch([peer("bot","12345"), peer("bot","12345","New_Name")]), /W04_DUPLICATE_ASSET/);
  assert.equal(checkOfficialBatch([peer("channel","-100123"), peer("bot","100123")]).length, 2);
});
test("reject malformed or ambiguous evidence without guessing legacy identities", () => {
  for (const x of [
    { kind:"gift", nftItemAddress:"gift-slug-1" },
    { kind:"username", nftItemAddress:addr("a"), approved:true },
    { kind:"phone_number", nftItemAddress:"0:123" },
    peer("channel","123"), peer("bot","-123"), peer("group","-0"),
    peer("bot","000123"), peer("bot","9223372036854775808"),
    peer("group","-100123","https://t.me/public"), peer("group","-100123","@joinchat/x"),
    { kind:"channel", publicHandle:"Public_Example" }, { kind:"private_chat", peerId:"-1", publicHandle:"Public_Example" },
    null,
  ]) assert.throws(() => normalizeOfficialIdentity(x), TypeError);
  assert.throws(() => checkOfficialBatch([]), /W04_BATCH_SHAPE/);
});
test("prior listed/pending/sold keys supplied by trusted caller block relisting; no mutations", () => {
  const prior = Object.freeze([Object.freeze(nft("gift","a"))]);
  assert.throws(() => checkOfficialBatch([nft("username","A")], prior), /W04_DUPLICATE_ASSET/);
  assert.deepEqual(checkOfficialBatch([nft("gift","b")], prior), [{kind:"gift",key:"ton:nft:"+addr("b")}]);
  assert.deepEqual(prior, [nft("gift","a")]);
});
test("expected version required; stale and invalid revisions fail closed", () => {
  assert.equal(nextOfficialListingVersion(3,3), 4);
  for (const pair of [[3,2], [3,4], [0,0], [3,"3"], [NaN,NaN], [Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER]]) {
    assert.throws(() => nextOfficialListingVersion(...pair), /W04_LISTING_VERSION_CONFLICT/);
  }
});

test("identity revision preserves historical peer identity and prior paid snapshot", () => {
  const before = Object.freeze(peer("channel","-100123","@Old_Handle"));
  const paid = Object.freeze({ ...normalizeOfficialIdentity(before), version: 2 });
  const revised = planOfficialIdentityRevision(before, peer("channel","-100123","@New_Handle"), 2, 2);
  assert.deepEqual(revised, {kind:"channel",key:"telegram:chat:-100123",publicHandle:"@new_handle",version:3});
  assert.ok(Object.isFrozen(revised));
  assert.deepEqual(paid, {kind:"channel",key:"telegram:chat:-100123",publicHandle:"@old_handle",version:2});
  assert.equal(before.publicHandle, "@Old_Handle");
});
test("identity revision refuses asset replacement, kind relabel and stale version", () => {
  assert.throws(() => planOfficialIdentityRevision(nft("username","a"),nft("username","b"),2,2), /W04_LISTING_IDENTITY_CONFLICT/);
  assert.throws(() => planOfficialIdentityRevision(nft("gift","a"),nft("username","A"),2,2), /W04_LISTING_IDENTITY_CONFLICT/);
  assert.throws(() => planOfficialIdentityRevision(peer("channel","-100123"),peer("group","-100123"),2,2), /W04_LISTING_IDENTITY_CONFLICT/);
  assert.throws(() => planOfficialIdentityRevision(peer("bot","123"),peer("bot","124"),2,2), /W04_LISTING_IDENTITY_CONFLICT/);
  assert.throws(() => planOfficialIdentityRevision(nft("gift","a"),nft("gift","A"),2,1), /W04_LISTING_VERSION_CONFLICT/);
  assert.equal(planOfficialIdentityRevision(nft("number","A"),nft("phone_number","a"),2,2).version, 3);
});
