# Unified V4 integration — not released

Base: main 2baec5e3ac4079b6416945bca7dfe1ac850ae077 (custody-first single transfer, recovery candidate, isolated V4 VPS services, historical real testnet evidence).
Sale policy source: 9aaf50b78cb0443d82b6b6382d35522ebe467239 (adjustable 0–5% fee, expiry, USDT anchor).

This branch is an integration candidate; neither prior V4 deployment manifest is authorized for the unified build. Existing V3 sources and historical V4 testnet generator modes remain unchanged.

First code integration: --unified-preview applies the fee snapshot, zero-fee payout suppression, oracle and seller-only price/expiry/anchor changes to the custody-first recovery candidate. The existing real-item emulator scenario tests owner permissions, 0/5% fee settings, authorized oracle, anchor/expiry editing, stale quote rejection, NFT delivery, zero platform payout and reserve settlement. No wallet or deployment scripts are produced. CI must pass before considering this code verified.

Important boundaries: sale terms are currently editable only AFTER the listing is active; the initial single-transfer payload still has only fixed TON price. Before release carry expiry and anchor through the original NFT payload, escrow persistence and authenticated idempotent registration, without an extra seller wallet confirmation or temporary unintended sale. Reconcile immutable original receipts vs mutable listing terms. Do not transplant the earlier pre-registration/cancellation state machine: its states 7/8 conflict with custody-first recovery. Real testnet qualification of the final merged ABI is required.

Remaining integration: seller UI, live quote/retry, finality fee decoding, order projection, one shared owner-wallet lane with contract-scoped attempt identity, oracle service and separate V4 VPS configuration. Choose one schema; do not run both candidate SQL versions. Existing V3 VPS and production database remain unchanged. Regenerate all four final addresses only after the combined contract tests pass. No release flags are enabled.
