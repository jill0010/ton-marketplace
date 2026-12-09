# Premium USDT-TON controlled acceptance — wrong-asset payment

Observed 2026-12-09 UTC. The invoice required 11.500000 USDT on TON (6 decimals). The submitted transaction was a native TON/GRAM transfer of 11,500,000,000 nano units, not a Jetton transfer. TON API trace and TON Center transaction data agree on the native transfer. The receiving wallet credited the full transfer; its transaction succeeded. Both wallet addresses match the invoice. The transaction occurred at 04:31:58 UTC within the invoice window. The stablecoin verifier correctly rejected it (HTTP 409); the invoice had no stablecoin receipt at inspection. The address-only QR code in the legacy checkout did not encode a Jetton master, and may lead to a native transfer.

- Sender transaction: a078658200fb2bb3c5746a4cc85f97554b1a11c35dc48e32e25937062521020e
- Receiver transaction: c999a153bedb79b9bd88590df30133f0f22786daccb5e8dfd94d48574e2cc141

Disposition: wrong-asset funds require operator reconciliation and return to the original sender in the actual asset, subject to verifying custody and any prior refund. No refund has been sent or verified. Do not mark this invoice paid in USDT or attempt another payment while unresolved. No stablecoin acceptance is earned by this incident. The existing stablecoin unmatched-transfer schema requires the expected token and must not be populated with a fabricated USDT receipt. Public route release remains unchanged. New TON checkout requires wallet Jetton transfer and rejects legacy QR clients.

## Manual reimbursement evidence — 2026-12-09

At 04:48:30 UTC (12:48:30 UTC+8), a native TON/GRAM transfer of 11,500,000,000 nano units credited the original buyer. TON API trace and TON Center v3 agree on the amount and recipient; the receiving transaction is finalized, not aborted or bounced, and its credit phase records 11,500,000,000. Ordinary receiving-side network fees are separate.

- Reimbursement sender transaction: d15a2947db40f35263a53fb3709de9fd68c1eba24e7cf89af178538e50930f49
- Buyer receiving transaction: a5aa60808ddb947470703c2011acc0038b62b74cbd5fd837330e9d0df001afcb
- Reimbursement source: 0:4bc3c966c035cf7595ee747ad33e92c07c7416e4de79690801b87d8baa8b23a6 (existing GRAM collection wallet).
- Original wrong-asset receiver: 0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7.
- Recipient matches the original payment sender: 0:05da27ad0235cb30480a0de4e6da6fbcfcc2b0a5fc924906791801e6567e6f93.

The operator supplied this hash as the refund evidence. Buyer reimbursement is evidenced, but the source differs from the original wrong-asset receiver; this is a cross-wallet reimbursement, not a direct refund from the original receiver. Internal treasury reconciliation and recovery of the original wallet's funds have not been verified. Do not issue another buyer refund. No USDT receipt, Premium delivery, renewed acceptance permit, or public release is implied. The previous statement that no refund was verified is superseded only as to this buyer reimbursement.
