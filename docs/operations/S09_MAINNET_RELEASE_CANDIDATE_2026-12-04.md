# S09 Mainnet V3 deployment candidate — offline, no transaction

**Status: NO-GO for Mainnet signing, deployment, trading or settlement.** Candidate frozen for preparation only. The project still requires explicit Mainnet transaction authorization and live verification.

- Read-only evidence: [Mainnet Release StateInit Offline Verification #47267299893](https://github.com/jill0010/ton-marketplace/actions/runs/47267299893) (success; artifact `f04-mainnet-stateinit-candidate`, ID `15808618829`).
- Source of evidence: `9a807bdea0bb8f2f80172e6d5d3955ea37e2fb3c`; verified that no production contract source file in `contracts/marketplace/contracts/` changed from that revision through `8cc2473c08fad6029bf846471e94242cc9d3185e`.
- Network: Mainnet global ID `-239`; 3 distinct validator public keys from the existing workflow variables; threshold 3/3.
- Deployer: `UQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVAx1-`.
- Treasury: `UQATKVTTzg0hlcAd1gBQlvB6JrTMRigfJwd2hsykaSUD17vC`.
- Deployment nonce: **`20261204`**, offline candidate only; **not** approval to deploy.

| Contract | Raw workchain:account ID | Offline StateInit hash (decimal) |
|---|---|---|
| MarketplaceReserveV3 | `0:bd721b32817af861a8943f1067b37baf74163594fe1e074666a7e2181d268cf8` | `56822347941003988064377720934967431589654160363520844506875107012277278372301` |
| NFTEscrowV2 | `0:5cb7f6d1c0ee055b96432ee0e8c6f58caa31bde5fc46f8b03390f23fb43a99bc` | `49768246675767815221161304595277379274519564416722188156287046922546993245842` |
| SettlementAttestationVerifierV3 | `0:6fa087d648f1856c84849b13638e6eaa00d2a2fff0f240bb257927d89e74f088` | `84651079558735984346368824106147997597989915800928439325905480429170172027704` |
| ReserveCoordinatorV3 | `0:3d7090e2135cd2254b76e510183e9cd700bc6d9c7152cf028dde4c2dc090512e` | `97416839266701238270428771017003463216968249620369135756033836880457577241109` |

**Address encoding warning:** Acton's offline output printed `kQ...` addresses; the first byte of each decoded address is `0x91`, marking a **test-only friendly encoding**, despite the candidate network global ID being -239. The raw account IDs above omit the encoding flags. **Never copy the `kQ...` forms into `V3_MAINNET_MARKETPLACE_ADDRESS` or into a Mainnet transaction.** After an explicitly authorized Mainnet deployment, verify the actual on-chain accounts and use a Mainnet-friendly encoding (or a supported raw format) for deployment configuration.

Candidate code-cell hashes (decimal):

| Contract | Compiled code hash |
|---|---|
| MarketplaceReserveV3 | `26627352222305905159086835524661221931333597152472415367313533650397962669720` |
| NFTEscrowV2 | `81598614757632845067695927561143533301816638303328283688424659201933137039160` |
| SettlementAttestationVerifierV3 | `48554242493581306809943871609685410612388248846918929602271324865431812983630` |
| ReserveCoordinatorV3 | `44220659510891585772478722253445660487247566930339294759940906561629100657154` |
| ReserveVaultV3 (code stored in Coordinator) | `107625309043853252011306698445185137821770107715334319494179553030855435418703` |

The existing local `prepare-v3-mainnet-tonconnect.ps1` refuses to proceed to its wallet-approval prompt unless its offline derivation exactly matches the recorded candidate nonce, four StateInit outputs, and five code hashes. It does not authorize deployment, and no interactive wallet or Mainnet transaction was used to create this manifest.

**Next S09 action:** after explicit Mainnet deployment approval, independent release checks, and confirmed wallet availability, use the existing interactive launcher once; verify on-chain addresses/bindings and only then set Supabase `V3_MAINNET_MARKETPLACE_ADDRESS`, configure Mainnet TONCenter and enable VPS read-only observer. Mainnet checkout and settlement remain disabled until their separate rollout gates pass.
