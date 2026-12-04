# S08 F03 — unattended TESTNET settlement evidence

Date: 2026-12-04. Network global ID: -3 only. Source: operator-supplied VPS journal and directory listing; not an independently downloaded chain receipt.

## Identity
- Runtime source revision: d78eafb4926335dc872a414f433da8b86e39f77b
- Marketplace: 0:29483b2bd26e796936c64d1583acdc91a36f308095c8474ceb7f0b4cdfb6693e
- Vault: 0:8f84f1bd8bb6479017d1fd8a759124424d14612e3cb0daacbc1ec82909d9f2be
- Order: 1
- Statement hash: 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059

## Operator journal (UTC+08:00)
```
Dec 04 10:20:27 lax683847 node[444570]: Unsigned testnet candidate queued 1
Dec 04 10:23:12 lax683847 node[443504]: TESTNET signature submitted 1 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:23:19 lax683847 node[443511]: TESTNET signature submitted 2 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:23:23 lax683847 node[443502]: TESTNET signature submitted 0 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:23:27 lax683847 node[444570]: Testnet quorum verified and prepared 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:28:32 lax683847 node[444570]: Confirmed TESTNET settlement 2ed7e369ed1d175ba5e93aba317602c73e5bc34128c1a79ec19ddaf8ba342059
Dec 04 10:28:48 lax683847 node[444570]: TESTNET order already submitted or reconciliation required 1
Dec 04 10:29:03 lax683847 node[444570]: TESTNET order already submitted or reconciliation required 1
```

Elapsed 485 seconds. The pinned submission script requires post-send Vault status 3, in-flight zero and paid amount equal to principal (200000000 nanotons for this order) before emitting its finalization marker. The worker emits the confirmation only after that marker. These values are inferred from the successful guarded script, not a separately retrieved receipt. The statement hash is not a transaction hash.

## Runtime correction
The systemd 95-acton.conf BindPaths mapping overlays the repository contract directory with /var/lib/ton-v3-testnet-settlement/acton-project. The operator stopped the worker, backed up the private copy, synchronized repository files, compared the worker and identity module, and restarted it. The legacy order lock was preserved. Future updates must synchronize the runtime copy while stopped and verify source parity before restart.

## Closure and handoff
Unattended TESTNET functional acceptance passed. Do not replay this order or remove its locks. Preserve original S01–S10 scope. S09 preparation may proceed without repeating the accepted transaction. Formal production release remains gated on existing release requirements, production key isolation (three testnet signers share one VPS), and explicit authorization. No mainnet transaction authorized or performed. Independent chain receipt archival and permanent runtime update integration remain outstanding; do not represent this operator journal as independent chain evidence.
