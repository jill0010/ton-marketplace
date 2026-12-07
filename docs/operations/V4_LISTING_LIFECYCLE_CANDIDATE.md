# V4 listing lifecycle candidate (not deployed)

The deployed V3 Marketplace and Escrow do not expose a code upgrade entrypoint. This branch changes the source for a replacement candidate; it must not be merged into a production deployment pipeline or used to route production assets until replacement topology and legacy asset handling are reviewed.

## Lifecycle
- Seller-only expected-price compare-and-set on pending or listed products. Existing buyer expected-price guard rejects stale quotes.
- Seller-only pending cancellation: Marketplace state 7 blocks purchases; Escrow confirms cancellation before releasing the exact asset index. Repeated cancellation queries are correlated by original product, query, item and seller.
- If deposit wins the race, the cancellation callback moves the product into the existing seller-return state 6, without activating sales. Existing refund callback confirms return before releasing the marketplace index.
- Escrow state 6 retains the cancelled original query; a late matching ownership notification moves to state 7 (late deposit recoverable), never listed. The original seller may request return using a fresh high-range query; state 8 waits for exact NFT excess acknowledgement. Exact transfer bounce restores recoverable state. Old query indexes remain reserved for replay protection.
- Existing active listing cancel/return path remains available. No refund of the old registration message value is implied.

## Production blockers
- Compilation/emulation and full regression tests, including ordering, retries, real Telegram item custody and late callback races, are mandatory. Code hash/topology and off-chain integrations must be re-verified before any cutover.
- Existing mainnet Product 2 (@gonganting, 265 TON) is still bound to the old contracts. A new contract cannot mutate this old registration; no asset movement or production replacement is authorized by this candidate commit. Do not clear browser state or present a new price as active until actual contract state confirms it.
- Existing orders, payouts, reserve vault bindings and seller asset recovery must remain on their original deployment until conclusively resolved. Do not switch addresses in place.
