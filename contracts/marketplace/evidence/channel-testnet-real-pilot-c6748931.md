# Second real-channel Testnet pilot: unattended settlement — closed

- Order: `c6748931-ec33-4cfc-b3f3-d7f402fe973b`
- Network: Testnet (-3), not a synthetic fixture.
- Runtime revision: `04b283910ff60da43e44d1abfc7aa990896e9550`
- Funding: 0.21 TON (0.01 price + 0.20 reserve); admitted payment evidence `b3abaab69c8d0be6b0d2a94bf8c136a5737f1cb153d85cc780dce436ac3c8437`.
- On-chain seller receipt: 0.01 TON; buyer reserve receipt: 0.20 TON. Credit amounts are before recipient transaction fees.
- Settlement: automatically coordinated three isolated signer processes, submitted once, authenticated both credits, closed the order through the owner-authorized reconciliation RPC.
- Statement: `6d8e91dd2357fd789edd1ca2e0bc6d78dbe3547eff82d25bd93b15582c1fa70c`
- Receipt evidence: `e899c280e6c53d0a2f354f76967e42966f0875866bd339a07ed504f6a4cd56b6`
- Dispatch: `3dbcfca4acc8ce7449d49da33409246b8840623623126f9b21cbbbd2145dde6e`
- Database closure: 2026-12-11T06:36:01.615005+00:00 (UTC); order and delivery both settled, payment remains historical funded.
- Operator logs show preserved submission lock, successful service completion and timer disablement on 2026-12-11. No manual settlement send was required.
- Runtime fixes retained NoNewPrivileges and pinned Lite Client authentication. 14 local regression tests passed before automatic settlement.
- Evidence JSON reconstructed from the persisted database JSONB receipt report using the producer's field order; the evidence digest is the recorded worker digest, not a new independent chain verification in this archive operation.
- Never replay deployment, funding or settlement for this order; retain all local submission locks and original evidence. No public or Mainnet release authorized by this result.
- Remaining acceptance: timeout cancellation and automated refund, then Mainnet integration/review. Single VPS and shared Telegram observer do not constitute three independent infrastructure or Telegram trust domains.
