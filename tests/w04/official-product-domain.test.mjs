import test from "node:test";
import assert from "node:assert/strict";
import {
  OFFICIAL_KINDS, normalizeOfficialIdentity, checkOfficialBatch, nextOfficialListingVersion, planOfficialIdentityRevision,
  planOfficialUploadDrafts, planOfficialDraftSave, saveOfficialDraftsAtomically,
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

const verified = (identity, tag) => ({
  identity, verificationRef: "identity-" + tag, saleRightRef: "rights-" + tag,
});

test("upload drafts join six categories by stable asset, preserve order and copy evidence", () => {
  const items = [nft("username","a"), nft("number","b"), nft("gift","c"),
    peer("channel","-1001"), peer("group","-1002","GroupName"), peer("bot","123","ExampleBot")];
  const evidence = items.map(verified).reverse();
  evidence[4].identity = nft("phone_number","B");
  const drafts = planOfficialUploadDrafts(items, evidence, []);
  assert.deepEqual(drafts.map(d => d.identity.kind), OFFICIAL_KINDS);
  assert.ok(Object.isFrozen(drafts));
  drafts.forEach((draft, i) => {
    assert.ok(Object.isFrozen(draft) && Object.isFrozen(draft.identity));
    assert.deepEqual(draft, { source:"official", state:"draft", identity:normalizeOfficialIdentity(items[i]),
      verificationRef:"identity-" + i, saleRightRef:"rights-" + i });
  });
  evidence[0].saleRightRef = "changed";
  items[5].publicHandle = "@OtherBot";
  assert.equal(drafts[5].saleRightRef, "rights-5");
  assert.equal(drafts[5].identity.publicHandle, "@examplebot");
});

test("upload drafts require independent, exact evidence and an explicit inventory for a single item", () => {
  const item = nft("gift","a");
  const proof = verified(item, 1);
  assert.equal(planOfficialUploadDrafts([item], [proof], [])[0].state, "draft");
  assert.throws(() => planOfficialUploadDrafts([item], [proof]), /W04_INVENTORY_REQUIRED/);
  assert.throws(() => planOfficialUploadDrafts([item], [proof], Array(1)), /W04_IDENTITY_SHAPE/);
  for (const evidence of [[], [proof,proof], [null], [{identity:item}], [{...proof, approved:true}],
    [{...proof, saleRightRef:" "}], [{...proof, verificationRef:123}], [{...proof, saleRightRef:"x\ny"}]]) {
    assert.throws(() => planOfficialUploadDrafts([item], evidence, []), /W04_EVIDENCE_/);
  }
  assert.throws(() => planOfficialUploadDrafts([{...item, saleRightRef:"self"}], [proof], []), /W04_NFT_IDENTITY/);
});

test("upload drafts reject stale handles, kind changes, substitutions and duplicate evidence", () => {
  const item = peer("channel","-10","CurrentName");
  for (const other of [peer("channel","-10","OldName"), peer("group","-10","CurrentName"),
    peer("channel","-11","CurrentName")]) {
    assert.throws(() => planOfficialUploadDrafts([item], [verified(other,1)], []), /W04_EVIDENCE_MISMATCH/);
  }
  assert.throws(() => planOfficialUploadDrafts([nft("gift","a")], [verified(nft("username","a"),1)], []),
    /W04_EVIDENCE_MISMATCH/);
  assert.throws(() => planOfficialUploadDrafts([item,nft("gift","a")], [verified(item,1),verified(item,2)], []),
    /W04_EVIDENCE_DUPLICATE/);
});

test("upload drafts reject a batch when the last asset is blocked or repeated", () => {
  const items = Object.freeze([nft("gift","a"), nft("number","b")]);
  const evidence = items.map(verified);
  assert.throws(() => planOfficialUploadDrafts(items,evidence,[nft("phone_number","B")]), /W04_DUPLICATE_ASSET/);
  assert.throws(() => planOfficialUploadDrafts([...items,items[0]],evidence,[]), /W04_DUPLICATE_ASSET/);
});

function pendingEdits() {
  const items = [peer("channel","-1001"), nft("number","a")];
  const proof = items.map(verified);
  const edits = planOfficialUploadDrafts(items, proof, []).map((draft, i) =>
    ({ draft, expectedVersion: i + 2 }));
  const current = proof.map((evidence, i) => ({ evidence, version: i + 2 })).reverse();
  return { edits, current };
}

test("draft save joins versions by asset and rebuilds immutable drafts in input order", () => {
  const { edits, current } = pendingEdits();
  current[0].evidence.identity = nft("phone_number","A");
  const result = planOfficialDraftSave(edits, current, []);
  assert.deepEqual(result, edits.map(({draft, expectedVersion}) => ({draft, version:expectedVersion+1})));
  assert.ok(Object.isFrozen(result));
  result.forEach(({draft}, i) => {
    assert.notEqual(draft, edits[i].draft);
    assert.ok(Object.isFrozen(result[i]) && Object.isFrozen(draft) && Object.isFrozen(draft.identity));
  });
  assert.equal(planOfficialDraftSave([edits[1]], [current[0]], [])[0].version, 4);
});

test("draft save refuses stale last version, missing inventory and newly occupied asset", () => {
  const { edits, current } = pendingEdits();
  assert.throws(() => planOfficialDraftSave(edits, current), /W04_INVENTORY_REQUIRED/);
  assert.throws(() => planOfficialDraftSave(edits, current, [nft("gift","A")]), /W04_DUPLICATE_ASSET/);
  current[0].version++;
  assert.throws(() => planOfficialDraftSave(edits, current, []), /W04_LISTING_VERSION_CONFLICT/);
  assert.equal(edits[0].expectedVersion, 2);
});

test("draft save rejects missing, duplicated or changed trusted evidence", () => {
  const { edits, current } = pendingEdits();
  for (const rows of [[], Array(2), [current[0],current[0]], [current[0],null]]) {
    assert.throws(() => planOfficialDraftSave(edits, rows, []), /W04_/);
  }
  for (const change of [{saleRightRef:"new"}, {verificationRef:"changed"},
    {identity:peer("group","-1001")}, {identity:peer("channel","-1001","ChangedName")}]) {
    const revised = { ...current[1], evidence:{...current[1].evidence, ...change} };
    assert.throws(() => planOfficialDraftSave(edits, [current[0],revised], []), /W04_DRAFT_MISMATCH/);
  }
});

test("draft save rejects duplicate, sparse, relabelled and expanded input", () => {
  const { edits, current } = pendingEdits();
  for (const batch of [Array(2), [edits[0], edits[0]], [{...edits[0], role:"root"}, edits[1]]]) {
    assert.throws(() => planOfficialDraftSave(batch, current, []), /W04_DRAFT_/);
  }
  const { draft } = edits[1];
  for (const change of [{state:"published"}, {source:"member"}, {price:0}, {identity:null},
    {identity:{...draft.identity, publicHandle:undefined}}, {identity:{...draft.identity, kind:"gift"}}]) {
    const altered = {...edits[1], draft:{...draft,...change}};
    assert.throws(() => planOfficialDraftSave([edits[0], altered], current, []), /W04_DRAFT_/);
  }
});

// Tiny disposable in-memory transaction model. The real storage adapter must
// later implement and prove the same write-time predicates on a real DB.
function transactionFixture({ authorized = true, mutateSnapshot, beforeCas, alterAck, commitError } = {}) {
  const { edits, current } = pendingEdits();
  const initial = current.map(row => ({
    ...row, source: "official", state: "draft", identityValid: true, saleRightValid: true,
  }));
  let rows = structuredClone(initial);
  const paid = Object.freeze({ identity: edits[0].draft.identity, version: 1, state: "paid" });
  const calls = [];
  const identityKey = row => normalizeOfficialIdentity(row.evidence.identity).key;
  const repository = {
    async withDraftWriteTransaction(work) {
      calls.push("begin");
      const staged = structuredClone(rows);
      let blocked = [];
      let stillAuthorized = authorized;
      const tx = {
        async authorizeOfficialDraftSave() {
          calls.push("authorize");
          return authorized;
        },
        async readOfficialDraftSaveSnapshot(keys) {
          calls.push("read");
          const snapshot = { currentRecords: structuredClone(staged.filter(r => keys.includes(identityKey(r)))),
            blockedIdentities: structuredClone(blocked) };
          mutateSnapshot?.(snapshot);
          return snapshot;
        },
        async compareAndSwapOfficialDrafts(changes) {
          calls.push("cas");
          beforeCas?.({
            staged, blocked, revoke: () => { stillAuthorized = false; },
          });
          const ack = [];
          for (const { draft, expectedVersion, version } of changes) {
            const row = staged.find(r => identityKey(r) === draft.identity.key);
            if (!stillAuthorized || !row || row.source !== "official" || row.state !== "draft" ||
                !row.identityValid || !row.saleRightValid || row.version !== expectedVersion ||
                blocked.some(i => normalizeOfficialIdentity(i).key === draft.identity.key) ||
                row.evidence.verificationRef !== draft.verificationRef || row.evidence.saleRightRef !== draft.saleRightRef ||
                !Object.keys(draft.identity).every(k => normalizeOfficialIdentity(row.evidence.identity)[k] === draft.identity[k])) {
              break;
            }
            row.version = version;
            ack.push({ key: draft.identity.key, previousVersion: expectedVersion, version });
          }
          return alterAck ? alterAck(ack) : ack.reverse();
        },
      };
      try {
        const result = await work(tx);
        if (commitError) throw new Error("commit failed");
        rows = staged;
        calls.push("commit");
        return result;
      } catch (e) {
        calls.push("rollback");
        throw e;
      }
    },
  };
  return { edits, repository, rows: () => structuredClone(rows), initial, paid, calls };
}

test("transaction save authorizes then loads and applies single or batch CAS; paid snapshot unchanged", async () => {
  for (const single of [true, false]) {
    const f = transactionFixture();
    const edits = single ? [f.edits[1]] : f.edits;
    const immutablePaid = structuredClone(f.paid);
    const result = await saveOfficialDraftsAtomically(edits, f.repository);
    assert.deepEqual(result, edits.map(({draft, expectedVersion}) => ({draft, version: expectedVersion + 1})));
    assert.deepEqual(f.calls, ["begin", "authorize", "read", "cas", "commit"]);
    assert.deepEqual(f.paid, immutablePaid);
    assert.ok(Object.isFrozen(result));
    for (const e of edits) assert.equal(f.rows().find(r => normalizeOfficialIdentity(r.evidence.identity).key === e.draft.identity.key).version,
      e.expectedVersion + 1);
  }
});

test("transaction save forbids unauthorized access before any repository read", async () => {
  const f = transactionFixture({ authorized: false });
  await assert.rejects(saveOfficialDraftsAtomically(f.edits, f.repository), /W04_DRAFT_FORBIDDEN/);
  assert.deepEqual(f.calls, ["begin", "authorize", "rollback"]);
  assert.deepEqual(f.rows(), f.initial);
  await assert.rejects(saveOfficialDraftsAtomically(f.edits, {}), /W04_DRAFT_TRANSACTION_REQUIRED/);
  const spoofed = [{...f.edits[0], actor: "root"}, f.edits[1]];
  await assert.rejects(saveOfficialDraftsAtomically(spoofed, f.repository), /W04_DRAFT_SHAPE/);
  assert.deepEqual(f.calls, ["begin", "authorize", "rollback"]);
});

test("transaction save rejects expired rights, changed state, stale versions and occupied inventory before writes", async () => {
  for (const mutateSnapshot of [
    s => { s.currentRecords[0].saleRightValid = false; },
    s => { s.currentRecords[0].identityValid = false; },
    s => { s.currentRecords[0].state = "paid"; },
    s => { s.currentRecords[0].source = "member"; },
    s => { s.currentRecords[0].version++; },
    s => { s.blockedIdentities.push(s.currentRecords[0].evidence.identity); },
  ]) {
    const f = transactionFixture({ mutateSnapshot });
    await assert.rejects(saveOfficialDraftsAtomically(f.edits, f.repository), /W04_/);
    assert.deepEqual(f.calls, ["begin", "authorize", "read", "rollback"]);
    assert.deepEqual(f.rows(), f.initial);
  }
});

test("transaction save rolls back the entire batch after a last-item CAS conflict or permission/evidence drift", async () => {
  for (const beforeCas of [
    ({staged}) => { staged[0].version++; },
    ({staged}) => { staged[0].saleRightValid = false; },
    ({staged}) => { staged[0].evidence.saleRightRef = "revoked-replaced"; },
    ({staged}) => { staged[0].state = "published"; },
    ({staged, blocked}) => { blocked.push(staged[0].evidence.identity); },
    ({revoke}) => { revoke(); },
  ]) {
    const f = transactionFixture({ beforeCas });
    await assert.rejects(saveOfficialDraftsAtomically(f.edits, f.repository), /W04_DRAFT_CAS_CONFLICT/);
    assert.deepEqual(f.calls, ["begin", "authorize", "read", "cas", "rollback"]);
    assert.deepEqual(f.rows(), f.initial);
  }
});

test("transaction save rejects malformed or partial CAS acknowledgements and commit failure", async () => {
  for (const alterAck of [
    a => a.slice(0,1), a => [a[0],a[0]], a => [{...a[0], version: 70},a[1]],
    a => [{...a[0], previousVersion: 70},a[1]], a => [{...a[0], extra:true},a[1]],
  ]) {
    const f = transactionFixture({ alterAck });
    await assert.rejects(saveOfficialDraftsAtomically(f.edits, f.repository), /W04_DRAFT_CAS_CONFLICT/);
    assert.equal(f.calls.at(-1), "rollback");
    assert.deepEqual(f.rows(), f.initial);
  }
  const f = transactionFixture({ commitError: true });
  await assert.rejects(saveOfficialDraftsAtomically(f.edits, f.repository), /commit failed/);
  assert.deepEqual(f.rows(), f.initial);
  assert.equal(f.calls.at(-1), "rollback");
});
