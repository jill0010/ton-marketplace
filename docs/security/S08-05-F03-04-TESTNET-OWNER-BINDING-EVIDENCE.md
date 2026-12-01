# S08-05 F03-04 — isolated 3/3 Testnet owner binding evidence

Disposition: PASS for the three owner-binding workflow steps. Mainnet NO_GO.

- Deployment: https://github.com/jill0010/ton-marketplace/actions/runs/46700750367
- Binding: https://github.com/jill0010/ton-marketplace/actions/runs/46704033736
- Binding source: 9992c948bb2dc50ba3858ad868800b9e7b8ba8ca
- Job: 142845150241; workflow_dispatch; first attempt; feature/reserve-refund-v3-audit; completed success.
- Logs show all four existing account code hashes verified on Testnet before binding, and F03_BIND_STEP_VERIFIED: 1, 2, 3.
- Step 1: Marketplace Escrow address and configured flag; step 2: Treasury address and configured flag; step 3: Coordinator address and configured flag. Script checks prior bindings before each subsequent send.
- No redeployment, purchase, settlement or Mainnet transaction in this workflow.
- Evidence is workflow log/getter assertions, not an independently archived transaction-hash manifest or a complete independent signer custody attestation.

Do not rerun the binding workflow. F03-04 owner configuration is closed at workflow evidence scope. F03-01 independent signer custody remains open.

## F04 handoff

Reuse the successful candidate bytecode and offline fixture evidence documented in S08-05-F04-BYTECODE-PROVENANCE-2026-12-01.md. Do not repeat unchanged compilation or fixture checks merely to close this binding step.

Remaining: independently approved real Mainnet deployer, treasury, three validator public keys and unique nonce; offline final StateInit/address manifest; final source freeze after F05. No private keys or seeds in repository. F05 and independent signer custody remain separate release gates. No Mainnet approval or transaction is implied.
