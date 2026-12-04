# S08-F05-02: offline authenticated-transfer regression acceptance

Date: 2026-12-02

## Evidence
- Workflow: [S08 F05 Focused Marketplace Escrow Security Regression — run 46719273323](https://github.com/jill0010/ton-marketplace/actions/runs/46719273323)
- Candidate commit: `291113e075178db72c516ecb79e3285ebc0ed15f`
- Artifact: `s08-f05-focused-security-regression` (GitHub artifact ID `15526347090`)
- Parent changes: `fead5a1` (testnet-only, two-sided Lite Client adapter), `53d1da2` (workflow registration), `291113e` (negative tests).
- Result: first-attempt success; Acton 172/172; RPC/finality separation 8/8; domain separation 4/4; exact wire/authenticated transfer offline tests 5/5.

## Accepted scope
- Both transaction cells are extracted from independently hash-matched supplied block bytes using exact account, logical time and transaction-cell hash.
- Original outbound and inbound wire Message Cell hashes, body hashes, addresses and nanoTON values are compared exactly.
- Distinct shard blocks require separate bytes. Testnet Lite Client composition is available to independently validate each side's checkpoint-to-Masterchain and Masterchain-to-shard account proof.
- The focused regression does **not** execute the live Lite Client. Offline malformed/missing evidence is rejected. No wallet secrets, deployment, payment, or signing occurred.

## Open release gates
- **F05-02 OPEN:** Run the composed adapter against an existing real testnet order, with both corresponding block BOCs, independently verified Masterchain anchors and account/shard proofs, plus recipient transaction success/credit checks. Archive precise block IDs, transaction hashes, message hash, and transcript. Do not mark payout final from successful emulator tests alone.
- **F05-01 OPEN:** Independently authenticate buyer NFT Item owner after delivery; callbacks/RPC alone do not suffice.
- **F03-01 OPEN:** Independent signers' operational audit and reviewer approval remain outstanding.
- **S09 MAINNET NO_GO.**

Do not repeat successful offline regression without changed inputs. Never start a new testnet purchase or mainnet transaction to satisfy these documentation requirements.
