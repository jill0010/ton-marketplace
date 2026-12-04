# S08-05 F03-01 — Isolated 3/3 verifier and order read-only result

- Workflow: https://github.com/jill0010/ton-marketplace/actions/runs/46750838846
- Commit: `5740470cad6eae0c44c88c24d62f73f8daacb5fb`
- Scope: existing isolated 3/3 TON Testnet contracts only; no wallet, settlement, or broadcast.
- Verifier: `kQAeznSLiBrXnv96g1Lq1is9gF-6hwT2UPbDau8s1RD_fEny`
- Verifier getters: networkGlobalId `-3`; epoch `1`; threshold `3`; signer indices 0, 1, 2 all match registered keys. Workflow succeeded.
- Marketplace: `kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM`
- Marketplace `nextOrderIdV3()` returned **1**; therefore **zero order IDs have been allocated** in this new isolated topology.
- The `canonicalSettlementEvidenceAvailable` field in the workflow was explicitly **null**, not true. Zero allocated orders means no real, new-topology order exists on which to ground a canonical settlement attestation. The historical S07-09 2/3 order cannot be migrated by reusing its proofs or identities.

## F03-01 disposition

The three user-submitted detached signatures over the separate non-settlement challenge have been archived in `S08-05-F03-01-OFFLINE-QUORUM-PASS-2026-12-02.md`; they do **not** authorize a settlement or satisfy the required 3/3 canonical-statement acceptance by themselves.

**Next meaningful gate:** explicitly scoped, approved, fresh isolated 3/3 **TESTNET** order evidence with a real per-order Vault and chain-verified settlement fields, if a real operational settlement signature is required. This must first establish a safe, authorized and fully evidenced scenario; do not auto-run a funded transaction, repeat historical order 1, invent fields, or sign an expired statement. Separately independently review signer custody/recovery access (particularly Debian root/BT-Panel) and obtain reviewer 迈凯森's evidence-based decision.

Status **F03-01 OPEN / S09 NO_GO**. Do not broaden S01–S10 framework, authorize Mainnet, or weaken the quorum.
