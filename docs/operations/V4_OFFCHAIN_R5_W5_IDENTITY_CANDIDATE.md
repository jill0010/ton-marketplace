# R5 W5R1 identity-only candidate — NO_GO

Candidate branch only, based on 154d90918f742f8bc52adb195ba42448ba524dd8. No production deployment or flags, no transaction/signData/broadcast/ownership actions. W5 support is opt-in at the verifier boundary (default false); the existing Edge Function call site remains unchanged and cannot enable W5. Existing V4R2 is retained. No SQL change. Standard W5R1 ordinary code and exact canonical library reference, default WC0 testnet wallet ID 2147483645 only, initial seqno zero, signature auth enabled, empty extensions at initial and live state. Two independent testnet GET account observations must agree on active account and state, public key, version and wallet ID. No custom subwallet IDs, arbitrary exotic cells, mainnet, or nonactive accounts. W5 live code library is accepted only if its embedded hash matches official W5R1. Test fixture comes from the pinned official compiled code, not a user's wallet. This proves identity only, not exclusive wallet control or a payment authorization.

Before staging deployment: review CI and runtime tests; preserve current isolated Edge source, enforce exact staging origin/Manifest proof domain on backend and browser; add isolated wallet UI (no mainnet provider) and test device prerequisites. A temporary tunnel hostname can change; never accept arbitrary domains supplied by the client. Staging W5 opt-in must be explicit and remain false until all safety checks pass. No production change. Physical device cases not_run; previous 12 scenarios remain required. Do not fund or deploy wallets as part of this task. An active W5 testnet account is still required.

Official references:
- https://docs.ton.org/contracts/standard/wallets/v5
- https://github.com/ton-blockchain/wallet-contract-v5/blob/4fab977f4fae3a37c1aac216ed2b7e611a9bc2af/build/wallet_v5.compiled.json
- https://docs.ton.org/contracts/standard/wallets/interact
