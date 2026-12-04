# S09 mainnet deployment — 2026-12-04

Source: operator-provided Acton deployment transcript, 07:27 UTC.
Deployment and immutable bindings reported verified by Acton; independent live RPC verification remains pending.

| Role | Mainnet address |
| --- | --- |
| MarketplaceReserveV3 | EQC9chsygXr4YaiUPxBns3uvdBY1lP4eB0Zmp-IYHSaM-B8H |
| NFTEscrowV2 | EQBct_bRwO4FW5ZDLuDoxvWMqjG95fxG-LAzkPI_tDqZvIms |
| ReserveCoordinatorV3 | EQA9cJDiE1zSJUt25RAYPpzXALxtnHFSzwKN3kwtwJBRLqfq |
| SettlementAttestationVerifierV3 | EQBvoIfWSPGFbISEmxNjjm6qANKi__DyQLsleSfYnnTwiMfI |
| Treasury | EQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD1-YH |

Network -239; candidate nonce 20261204; verifier threshold 3.
Candidate source: 56869c8dac6876d7ae6e7e5463b364e55f7d159e.
Operator transcript reports escrow, treasury and coordinator configured and escrow marketplace binding matched.
Do not redeploy on the basis of this record.

Production integration: configure V3_MAINNET_MARKETPLACE_ADDRESS and TONCENTER_MAINNET_API_KEY in production Edge Function secrets; verify live contracts and bindings, start staged read-only observer after successful single run, configure verified official collection allowlist, complete listing/purchase/settlement integration.
Customer trading remains disabled. No independent security audit or trading release is asserted by this record.
