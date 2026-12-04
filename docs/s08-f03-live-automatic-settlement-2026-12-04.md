# S08 F03 — live automatic settlement acceptance, 2026-12-04

## Scope and provenance
TON TESTNET only (global ID -3). Operator-supplied VPS journal and command output in the project conversation, not independently downloaded raw chain receipts. Runtime source revision d78eafb4926335dc872a414f433da8b86e39f77b. No new transaction is authorized by this record.

- Marketplace: 0:29483b2bd26e796936c64d1583acdc91a36f308095c8474ceb7f0b4cdfb6693e
- Vault: 0:8f84f1bd8bb6479017d1fd8a759124424d14612e3cb0daacbc1ec82909d9f2be
- Order: 1
- Statement hash: 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059

## Operator journal excerpts (UTC+08)
```text
Dec 04 10:20:27 lax683847 node[444570]: Unsigned testnet candidate queued 1
Dec 04 10:23:12 lax683847 node[443504]: TESTNET signature submitted 1 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:23:19 lax683847 node[443511]: TESTNET signature submitted 2 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:23:23 lax683847 node[443502]: TESTNET signature submitted 0 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:23:27 lax683847 node[444570]: Testnet quorum verified and prepared 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:28:32 lax683847 node[444570]: Confirmed TESTNET settlement 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:28:48 lax683847 node[444570]: TESTNET order already submitted or reconciliation required 1
Dec 04 10:29:03 lax683847 node[444570]: TESTNET order already submitted or reconciliation required 1
```

Elapsed 485 seconds. The worker emits confirmation only after the Acton script returns F03_TESTNET_SETTLEMENT_FINALIZED. The script checks testnet identity, status 3, in-flight zero and paid amount equal to the signed principal (200000000 nanotons for this order). These are script-implied postconditions, not a separate raw getter capture. Statement hash is not a transaction hash.

## Runtime incident and resolution
The systemd 95-acton.conf BindPaths mapped /var/lib/ton-v3-testnet-settlement/acton-project over /opt/ton-marketplace/contracts/marketplace. The old copy lacked v3-testnet-order-identity.mjs. Operator backed up and synchronized the project copy, compared worker and identity files, and restarted the service. Automatic enqueue and finalization then succeeded. Historical submission locks were retained. Future updates must synchronize the bound project before restarting; this document does not implement that automation.

## Acceptance and handoff
Functional automatic testnet settlement: PASS on operator-provided evidence. No replay or new order required. Preserve all locks and signed records. Raw chain transaction identifiers and independent final getter output are not included in this archive. Three signers were hosted on one VPS for testnet; this does not establish production independent key custody. S08 functional acceptance may be recorded as complete; formal production release authorization remains subject to existing S01–S10 gates. S09 preparation may proceed without mainnet broadcast. Do not interpret this record as mainnet deployment approval.
