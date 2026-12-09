# Premium USDT-TON controlled acceptance — wrong-asset payment

Observed 2026-12-09 UTC. The invoice required 11.500000 USDT on TON (6 decimals). The submitted transaction was a native TON/GRAM transfer of 11,500,000,000 nano units, not a Jetton transfer. TON API trace and TON Center transaction data agree on the native transfer. The receiving wallet credited the full transfer; its transaction succeeded. Both wallet addresses match the invoice. The transaction occurred at 04:31:58 UTC within the invoice window. The stablecoin verifier correctly rejected it (HTTP 409); the invoice had no stablecoin receipt at inspection. The address-only QR code in the legacy checkout did not encode a Jetton master, and may lead to a native transfer.

- Sender transaction: a078658200fb2bb3c5746a4cc85f97554b1a11c35dc48e32e25937062521020e
- Receiver transaction: c999a153bedb79b9bd88590df30133f0f22786daccb5e8dfd94d48574e2cc141

Disposition: wrong-asset funds require operator reconciliation and return to the original sender in the actual asset, subject to verifying custody and any prior refund. No refund has been sent or verified. Do not mark this invoice paid in USDT or attempt another payment while unresolved. No stablecoin acceptance is earned by this incident. The existing stablecoin unmatched-transfer schema requires the expected token and must not be populated with a fabricated USDT receipt. Public route release remains unchanged. New TON checkout requires wallet Jetton transfer and rejects legacy QR clients.
